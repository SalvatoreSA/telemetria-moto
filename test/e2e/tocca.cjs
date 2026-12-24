// Tocca tutto: in ogni pagina prova ogni comando che si vede, uno alla volta, e poi quelli del pannello che si apre.
// Le altre parti vanno da una pagina all'altra con l'indirizzo e toccano solo ciò che serve loro: così il 23/12/2026 nessuna si
// è accorta che, dopo Impostazioni o un gruppo, ogni tocco sulla barra dava un errore del codice (l'ha visto il proprietario).
// LINGUA=de-DE la stessa cosa in un'altra lingua (o en-GB, fr-FR, es-ES): un testo confrontato con una parola italiana qui si romperebbe.
// FINTA=1 una lingua che non esiste: il dizionario inglese arriva con tutte le lettere cambiate («Ñëŵ řïđë»). Chi è scritto con le lettere di
//   sempre non è passato da $t, e chi usa l'app in un'altra lingua lo leggerebbe in italiano.
// Qui non si controlla che un comando faccia la cosa giusta, solo che non risponda con un errore e non lasci la pagina vuota.
const { part, ok, open, signup, saveRide, sleep, flat, FINTA, plain } = require('./lib.cjs');

// non si toccano: ciò che cancella o fa uscire, il replay 3D e la registrazione (hanno le loro parti), i siti degli altri
const SKIP = /elimina|esci|togli|cancella|scarta|3d|fermare|delete|log out|leave|remove|discard|löschen|abmelden|verlassen|entfernen|verwerfen|supprimer|déconnecter|quitter|retirer|enlever|jeter|eliminar|cerrar|salir|quitar|descartar/i, HOT = '#startBtn, [data-radio]';
const LIST = `a[href], button, select, summary, input[type=checkbox], input[type=radio], [role=tab], [role=button]`;
const CODE = /is not a function|is not defined|undefined|null is not|Cannot read|Errore dell'app|\[object/;

part(async browser => {
  const m = await open(browser); await signup(m, 'Tocca Tutto');
  await m.page.evaluate(async () => { const api = await import('./js/api.js'); await api.addBike({ name: 'Moto prova', kind: 'naked', color: '#c8102e', tyre_w: 180, odo_km: 7000 }, true); });
  const a = await saveRide(m.page, { road: { lat: 43.95, lon: 11.45 }, v: 14, title: 'Giro da toccare', ago: 5400, bike: true, visibility: 'public' }); await saveRide(m.page, { road: a.road, v: 12.5, title: 'Lo stesso, piano', ago: 90000 });
  const [group, session] = await m.page.evaluate(async () => { const api = await import('./js/api.js'), g = await api.createGroup('Gruppo da toccare'); return [g, await api.startSession(g, 'Uscita da toccare')]; });
  const state = await m.ctx.storageState(); await m.ctx.close();
  const PAGES = ['#/', '#/giri', '#/giro/' + a.id, '#/giri/mappa', '#/giri/riepilogo', '#/esplora', '#/strada/' + a.road, '#/registra', '#/gruppi', '#/gruppo/' + group, '#/uscita/' + session, '#/garage', '#/impostazioni', '#/notifiche'];
  const broken = [], done = {}, foreign = new Map(); let touched = 0;

  // una pagina del browser che prova le pagine dell'app di una coda
  const worker = async (queue, pc) => {
    const t = await open(browser, { who: pc ? 'computer' : 'telefono', pc, state, geo: { latitude: 43.7696, longitude: 11.2558 } }), { page } = t; let last = '';
    const words = async () => { for (const [x, where] of await t.words()) if (!foreign.has(x)) foreign.set(x, `${last} (${where})`); };
    const say = why => { const s = `${pc ? 'PC ' : ''}${last}: ${flat(why).slice(0, 130)}`; if (!broken.includes(s)) broken.push(s); };
    page.on('pageerror', e => say(e.message)); page.on('console', x => { if (x.type() === 'error' && CODE.test(x.text())) say(x.text()); }); page.on('dialog', d => d.dismiss().catch(() => {}));
    // i comandi che si vedono adesso dentro root, con una firma per ritrovarli dopo aver ricaricato
    const list = root => page.evaluate(([sel, root, hot]) => {
      const seen = {}, r = document.querySelector(root) || document.body;
      return [...r.querySelectorAll(sel)].filter(e => { const b = e.getBoundingClientRect(); return b.width > 4 && b.height > 4 && !e.disabled && getComputedStyle(e).visibility !== 'hidden' && !e.matches(hot) && !e.closest('[inert]'); }).map(e => {
        const h = e.getAttribute('href') || '', name = (e.getAttribute('aria-label') || e.innerText || e.id || e.name || e.closest('label')?.innerText || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 44);
        const k = `${e.tagName}|${e.id}|${[...e.attributes].filter(x => x.name.startsWith('data-') && x.name !== 'data-old').map(x => x.name + '=' + x.value).join(',')}|${h}|${name}`; seen[k] = (seen[k] || 0) + 1;
        return { k, n: seen[k], name, out: /^(https?:|mailto:|geo:|blob:)/.test(h) || e.target === '_blank' };
      });
    }, [LIST, root, HOT]);
    const touch = (c, root) => page.evaluate(([sel, root, k, n]) => {
      const r = document.querySelector(root) || document.body, seen = {};
      for (const e of r.querySelectorAll(sel)) {
        const b = e.getBoundingClientRect(); if (!(b.width > 4 && b.height > 4) || e.disabled) continue;
        const h = e.getAttribute('href') || '', name = (e.getAttribute('aria-label') || e.innerText || e.id || e.name || e.closest('label')?.innerText || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 44);
        const key = `${e.tagName}|${e.id}|${[...e.attributes].filter(x => x.name.startsWith('data-') && x.name !== 'data-old').map(x => x.name + '=' + x.value).join(',')}|${h}|${name}`; seen[key] = (seen[key] || 0) + 1;
        if (key === k && seen[key] === n) { if (e.tagName === 'SELECT') { e.selectedIndex = (e.selectedIndex + 1) % e.options.length; e.dispatchEvent(new Event('change', { bubbles: true })); } else e.click(); return true; }
      }
      return false;
    }, [LIST, root, c.k, c.n]);
    const look = async () => {
      // un comando può ricaricare la pagina (la lingua): si guarda quando è tornata
      await sleep(200); await page.waitForFunction(() => document.readyState === 'complete' && document.body.innerText.trim().length > 4, null, { timeout: 8000 }).catch(() => {});
      const s = await page.evaluate(() => ({ toast: document.querySelector('.toast')?.textContent || '', err: document.querySelector('#app .err')?.textContent || '', text: document.body.innerText.trim().length, sheet: !!document.querySelector('.sheet'), over: !!document.querySelector('.alarm, .r3d, .dash, .shotbox, .viewer'), hash: location.hash }));
      if (CODE.test(s.toast)) say(s.toast); if (CODE.test(s.err)) say(s.err); if (s.text < 5) say('pagina vuota'); if (FINTA) await words(); return s;
    };
    while (queue.length) {
      const hash = queue.shift(), short = hash.replace(/[0-9a-f-]{36}/, '…'), back = async () => { await t.go(hash, '#app .page', 400); await page.waitForFunction(() => !document.querySelector('.load, [aria-busy=true]'), null, { timeout: 8000 }).catch(() => {}); };
      last = short; await back(); if (FINTA) await words(); const all = (await list('body')).filter(c => !c.out && !SKIP.test(plain(c.name))), seen = new Set(); let n = 0;
      // elenchi lunghi di cose uguali (strade, giri, curve): bastano le prime tre
      const kinds = {}, todo = all.filter(c => { const g = c.k.replace(/[0-9a-f-]{36}|\d+/g, '#').split('|').slice(0, 4).join('|'); kinds[g] = (kinds[g] || 0) + 1; return kinds[g] <= 3; });
      for (const c of todo) {
        if (seen.has(c.k + c.n)) continue; seen.add(c.k + c.n); last = `${short} › ${c.name}`;
        if (!await touch(c, 'body')) { await back(); if (!await touch(c, 'body')) continue; }
        n++; const s = await look();
        if (s.sheet) {
          const inside = (await list('.sheet')).filter(x => !x.out && !SKIP.test(plain(x.name))), k2 = {};
          for (const x of inside.filter(q => { const g = q.k.replace(/[0-9a-f-]{36}|\d+/g, '#').split('|').slice(0, 4).join('|'); k2[g] = (k2[g] || 0) + 1; return k2[g] <= 2; })) {
            last = `${short} › ${c.name} › ${x.name}`;
            if (!await page.$('.sheet') || !await touch(x, '.sheet')) { await back(); if (!await touch(c, 'body')) break; await sleep(260); if (!await touch(x, '.sheet')) continue; }
            n++; await look();
          }
          await back();
        } else if (s.over || s.hash !== hash && !(hash === '#/' && !s.hash)) await back();
      }
      done[(pc ? 'PC ' : '') + short] = n; touched += n;
    }
    await t.ctx.close();
  };
  const phone = PAGES.slice(), desk = ['#/', '#/giri', '#/giro/' + a.id, '#/esplora', '#/gruppo/' + group, '#/impostazioni', '#/garage'];
  await Promise.all([worker(phone, false), worker(phone, false), worker(phone, false), worker(desk, true), worker(desk, true)]);
  const of = k => broken.filter(b => b.startsWith(k + ':') || b.startsWith(k + ' ›'));
  for (const [k, n] of Object.entries(done)) { const bad = of(k); ok(`${k}: ${n} comandi`, n > 0 && !bad.length, bad.join(' | ')); }
  if (FINTA) ok('ogni parola passa dalle traduzioni', !foreign.size, [...foreign].slice(0, 8).map(([x, w]) => `«${x.slice(0, 60)}» ${w}`).join(' | '));
  const rest = broken.filter(b => !Object.keys(done).some(k => of(k).includes(b))); ok(`toccati ${touched} comandi: nessuno risponde con un errore del codice`, !rest.length && touched > 150, rest.join(' | '));
});
