// Guardare l'app com'è adesso: schermate di una o più pagine, coi difetti che si possono misurare.
//   node test/guarda.cjs home giri esplora                 telefono dritto
//   node test/guarda.cjs --tutto giro                      anche telefono girato, telefono stretto (320) e computer
//   node test/guarda.cjs 'giro@[data-tab=guida]'           dopo l'apertura tocca quel comando (più d'uno: a@b@c)
//   node test/guarda.cjs cruscotto                         parte davvero, coi sensori finti, e fotografa lo strumento
// Pagine: accesso, home, giri, mappa, riepilogo, giro, esplora, anello, strada, gruppi, avvisi, impostazioni, garage,
//   registra, cruscotto, oppure un indirizzo dell'app ('#/gruppo/…').
// Opzioni: --tel --land --piccolo --pc (--tutto = tutti e quattro) · --misura 375x553 uno schermo qualunque (SAFE= senza tacche)
//   --intera tutta la pagina · --out cartella
//   --scuro col tema scuro · --lingua en (de, fr, es) come chi ha il telefono in quella lingua
//   --finta con una lingua che non esiste («Ñëŵ řïđë»): dice quali parole non passano dalle traduzioni
//   --giri tre giri di prova (uno su una strada vera; si mettono da soli se una pagina ne ha bisogno) · --nuovo utente nuovo
// L'utente di prova (zz_…) si ricorda fra una volta e l'altra, in una cartella temporanea: lo toglie scripts/pulizia.mjs.
// Serve il sito su :8080 (python3 -m http.server 8080 --bind 127.0.0.1) o BASE=…
process.env.PART = 'vista'; process.env.SAFE ??= '1'; if (process.argv.includes('--scuro')) process.env.SCURO = '1'; if (process.argv.includes('--finta')) process.env.FINTA = '1';
{ const l = process.argv[process.argv.indexOf('--lingua') + 1]; if (process.argv.includes('--lingua')) process.env.LINGUA = { en: 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES' }[l] || l; }
const fs = require('fs'), os = require('os'), path = require('path'), { chromium } = require('playwright');
const { BASE, open, signup, sensors, circle, saveRide, sleep, errs, GL } = require('./e2e/lib.cjs');

const args = process.argv.slice(2), has = k => args.includes(k), val = k => (has(k) ? args[args.indexOf(k) + 1] : null);
const DIR = path.join(os.tmpdir(), 'piega-prova'), STATE = path.join(DIR, 'stato.json'), OUT = val('--out') || path.join(DIR, 'schermate');
for (const d of [DIR, OUT]) fs.mkdirSync(d, { recursive: true });
const want = args.filter((a, i) => !a.startsWith('--') && !['--out', '--misura', '--lingua'].includes(args[i - 1]));
if (!want.length) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n')); process.exit(2); }

// nome → indirizzo e qualcosa che compare quando la pagina è pronta
const PAGES = {
  accesso: ['#/accedi', '#af'], home: ['#/', '.hero'], giri: ['#/giri', '.top'], mappa: ['#/giri/mappa', '.leaflet-container'], riepilogo: ['#/giri/riepilogo', '.top'],
  esplora: ['#/esplora', '.xlist .item'], anello: ['#/esplora/anello', '.top'], strada: ['#/strada/2uafb1', '#who'], gruppi: ['#/gruppi', '.top'], avvisi: ['#/notifiche', '.top'],
  impostazioni: ['#/impostazioni', '.top'], garage: ['#/garage', '.top'], registra: ['#/registra', '#rows'],
};
const VIEWS = { tel: { width: 390, height: 844 }, land: { width: 844, height: 390 }, piccolo: { width: 320, height: 568 }, pc: null };
const size = (val('--misura') || '').match(/^(\d+)x(\d+)$/); if (size) VIEWS.misura = { width: +size[1], height: +size[2] };
const views = Object.keys(VIEWS).filter(v => has('--' + v) || (has('--tutto') && v !== 'misura')); if (!views.length) views.push('tel');

// Difetti che si misurano da soli, nella pagina aperta. Non sostituiscono l'occhio: dicono dove guardare.
function measure(touch) {
  const out = [], txt = e => (e.getAttribute('aria-label') || e.textContent || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const tag = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const say = (k, e, x = '') => out.push(`${k}: ${tag(e)} «${txt(e)}»${x ? ' ' + x : ''}`);
  const seen = e => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let n = e; n && n !== document; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < .05) return false; } return true; };
  const top = document.querySelector('.sheet') || document.querySelector('.r3d') || document.querySelector('.dash:not([hidden])') || document.body, els = [...top.querySelectorAll('*')].filter(e => !e.closest('.leaflet-container,svg,[data-old]') && seen(e));
  // esce di lato
  for (const s of [document.querySelector('#app'), document.querySelector('.sheet')]) if (s && s.scrollWidth > s.clientWidth + 1) {
    const w = els.filter(e => e.getBoundingClientRect().right > s.getBoundingClientRect().right + 1 && !e.closest('[style*="overflow"],.hs,.chips')).pop(); if (w) say('esce di lato', w, `di ${Math.round(w.getBoundingClientRect().right - s.getBoundingClientRect().right)} px`);
  }
  const own = e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
  const rgb = c => { const m = c.match(/[\d.]+/g); return m ? [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]] : [0, 0, 0, 0]; };
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  for (const e of els) {
    const s = getComputedStyle(e);
    if (own(e)) {
      if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && /hidden|clip/.test(s.overflowX)) say(s.textOverflow === 'ellipsis' ? 'tagliato coi puntini' : 'testo tagliato', e);
      if (parseFloat(s.fontSize) < 11) say('testo piccolo', e, s.fontSize);
      // contrasto sul primo sfondo pieno sotto il testo (immagini e sfumature non si misurano)
      let bg = null, op = 1; const lay = [];
      for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n); op *= +c.opacity; if (c.backgroundImage !== 'none') { bg = false; break; } const b = rgb(c.backgroundColor); if (b[3] > 0) { lay.push(b); if (b[3] === 1) { bg = true; break; } } }
      if (bg !== false && !e.closest(':disabled')) {
        let b = [255, 255, 255, 1]; for (const l of lay.reverse()) b = over(l, b);
        const f = rgb(s.color), t = over([f[0], f[1], f[2], f[3] * op], b), a = lum(t), z = lum(b), r = (Math.max(a, z) + .05) / (Math.min(a, z) + .05), big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && +s.fontWeight >= 700);
        if (r < (big ? 3 : 4.5)) say('poco contrasto', e, `${r.toFixed(1)}:1`);
      }
    }
    if (e.matches('.dash button, .alarm button') && e.getBoundingClientRect().bottom > innerHeight + 1) say('fuori dallo schermo', e, `di ${Math.round(e.getBoundingClientRect().bottom - innerHeight)} px`);
    if (e.matches('a[href],button,select,textarea,input:not([type=hidden]),[role=button],summary')) {
      if (!txt(e) && !e.title && !e.labels?.length && !e.getAttribute('aria-labelledby') && !e.querySelector('[aria-label],title')) say('comando senza nome', e);
      if (e.matches('input,select,textarea') && !e.labels?.length && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby')) say('campo senza etichetta', e);
      const inText = e.matches('a') && e.parentElement && own(e.parentElement), r = e.getBoundingClientRect();
      if (touch && !inText && !e.matches('input[type=range]') && (r.width < 44 || r.height < 44)) {
        // può prendere il tocco anche attorno (etichetta, ::before allargato): si prova dove cade il dito
        const box = e.closest('label') || e; box.scrollIntoView({ block: 'center', inline: 'center' }); const q = box.getBoundingClientRect(), x = q.x + q.width / 2, y = q.y + q.height / 2, hit = (a, b) => { const h = document.elementFromPoint(a, b); return h && (h === box || box.contains(h) || h.closest('label') === box); };
        const far = (dx, dy) => { let k = 0; while (k < 44 && hit(x + dx * (k + 1), y + dy * (k + 1))) k++; return k; };      // fin dove risponde, in quella direzione
        let w = Math.max(q.width, far(-1, 0) + far(1, 0)), h = Math.max(q.height, far(0, -1) + far(0, 1));
        // qualcosa che resta fermo in alto (le linguette del giro) può coprirne un pezzo solo in quel punto: si riprova più in basso
        if (h < 40) { const a = document.querySelector('#app'), was = a.scrollTop; a.scrollTop -= 90; const q2 = box.getBoundingClientRect(); if (q2.y !== q.y) { const y0 = q2.y + q2.height / 2, up = d => { let k = 0; while (k < 44) { const z = document.elementFromPoint(x, y0 + d * (k + 1)); if (!z || !(z === box || box.contains(z) || z.closest('label') === box)) break; k++; } return k; }; h = Math.max(h, up(-1) + up(1)); } a.scrollTop = was; }
        if ((w < 40 && h < 120) || h < 40) say('piccolo da toccare', e, `${Math.round(w)}×${Math.round(h)}`);
      }
    }
    if (e.matches('img:not([alt])')) say('immagine senza alt', e);
    // un pulsante si legge in un colpo d'occhio: se il testo va a capo le parole sono troppe o il posto è poco
    if (e.matches('.btn, .chip')) { const g = document.createRange(), ys = []; for (const k of e.childNodes) if (k.nodeType === 3 && k.data.trim()) { g.selectNodeContents(k); for (const r of g.getClientRects()) if (r.width > 2 && !ys.some(y => Math.abs(y - r.top) < 8)) ys.push(r.top); } if (ys.length > 1) say('pulsante su più righe', e, `${ys.length}`); }
  }
  const ids = [...document.querySelectorAll('[id]')].filter(e => !e.closest('[data-old],svg')).map(e => e.id), dup = [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))]; if (dup.length) out.push(`id doppi: ${dup.join(', ')}`);
  document.querySelector('#app').scrollTop = 0;
  return [...new Set(out)];
}

(async () => {
  await fetch(BASE).catch(() => { console.log(`${BASE} non risponde: avvia il sito (python3 -m http.server 8080 --bind 127.0.0.1)`); process.exit(1); });
  const browser = await chromium.launch({ args: GL, proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
  let state = !has('--nuovo') && fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE)) : null;
  const GUEST = w => /^(accesso|#\/(accedi|s|segui)\b)/.test(w);
  if (!want.every(GUEST)) {                                        // utente di prova, coi giri se servono
    const t = await open(browser, { state: state?.site === BASE ? state.storage : undefined }), rides = has('--giri') || want.some(w => /^(giro|giri|mappa|riepilogo|home)\b/.test(w));
    if (state?.site !== BASE) state = null;
    if (state) { await t.page.goto(BASE); if (!await t.page.waitForSelector('.hero', { timeout: 15000 }).catch(() => null)) { console.log('L\'utente di prova di prima non c\'è più: ne creo un altro (--nuovo).'); fs.rmSync(STATE); await browser.close(); process.exit(1); } }
    else { const u = await signup(t, 'Pilota Prova'); state = { site: BASE, user: u.user, rides: [] }; await t.page.evaluate(async () => { const api = await import('./js/api.js'); await api.addBike({ name: 'La mia moto', kind: 'naked', color: '#2f5fd0', tyre_w: 180, odo_km: 12500 }, true); }); }
    if (rides && !state.rides.length) for (const o of [{ road: { lat: 43.9, lon: 11.6 }, title: 'Domenica in Mugello', bike: true, ago: 5 * 864e2 }, { v: 20, n: 900, title: 'Dopo il lavoro', bike: true, ago: 2 * 864e2 }, { v: 17, n: 700, title: 'Giro di prova', bike: true, ago: 7200 }]) state.rides.push((await saveRide(t.page, o)).id);
    state.storage = await t.ctx.storageState(); for (const o of state.storage.origins) o.localStorage = o.localStorage.filter(x => x.name !== 'piega_tema'); fs.writeFileSync(STATE, JSON.stringify(state)); await t.ctx.close();
    console.log(`utente ${state.user}, ${state.rides.length} giri · ${OUT}`);
  }
  let n = 0;
  for (const v of views) {
    const pc = v === 'pc', tabs = {};
    for (const w of want) {
      // chi è entrato non vede l'accesso: le pagine da ospite hanno il loro browser
      const who = GUEST(w) ? 'ospite' : 'pilota', t = tabs[who] ||= await open(browser, { who: `${who} ${v}`, pc, state: who === 'ospite' ? undefined : state.storage, geo: { latitude: 43.7696, longitude: 11.2558 }, extra: pc ? {} : { viewport: VIEWS[v] } }), { page, ctx } = t;
      const [name, ...taps] = w.split('@'), live = name === 'cruscotto', [hash, sel] = name.startsWith('#') ? [name, '.top, #af, .dash'] : name === 'giro' ? [`#/giro/${state.rides[0]}`, '#tabs'] : live ? ['#/registra', '#startBtn'] : PAGES[name] || [];
      if (!hash) { console.log(`Pagina «${name}» che non conosco.`); continue; }
      if (live && pc) { console.log('cruscotto · pc: si registra solo dal telefono'); continue; }
      const before = errs.length, file = path.join(OUT, `${w.replace(/^#\//, '').replace(/[^\w-]+/g, '-').replace(/-+$/, '')}-${v}.png`);
      try {
        await t.go(hash, sel); await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await sleep(500);
        if (live) {                                    // cerchio di 100 m a 20 m/s, curva a destra
          await sensors(page); await page.click('#startBtn'); await page.waitForSelector('.dash'); await page.evaluate(() => { window.__sim.yaw = -0.2 * 180 / Math.PI; });
          const at = circle(100, 20, 43.7696, 11.2558); for (let k = 0; k < 14; k++) { await ctx.setGeolocation(at(k)); await sleep(1000); }
        }
        for (const s of taps) { await page.click(s, { timeout: 5000 }); await sleep(900); }
        const bad = await page.evaluate(measure, !pc); for (const [x, e] of await t.words()) bad.push(`non tradotto: «${x.slice(0, 110)}» (${e})`);
        if (has('--intera') && !live) { await page.addStyleTag({ content: 'html,body{overflow:visible!important;height:auto!important}html{position:relative}#app{position:static!important;overflow:visible!important}.has-nav #app{margin-left:var(--side,0)!important}.nav{position:absolute!important}@media(min-width:960px),(orientation:landscape){.nav{bottom:auto!important;height:100vh}}.stick,.tabs,.gobar{position:static!important}' }).then(h => h.evaluate(e => { e.id = 'intera'; })); await sleep(200); } await page.screenshot({ path: file, fullPage: has('--intera') && !live }); await page.evaluate(() => document.getElementById('intera')?.remove());
        const err = errs.slice(before); n += bad.length + err.length;
        console.log(`${w} · ${v}: ${path.basename(file)}${bad.length || err.length ? '' : ' · niente da segnalare'}`); for (const b of [...err.map(e => 'ERRORE ' + e), ...bad]) console.log('   ' + b);
        // il giro lasciato a metà si butta, o la pagina dopo si apre col pannello «Registrazione interrotta»
        if (live) { await page.goto('about:blank'); await page.goto(BASE); await page.evaluate(async () => { const { idb } = await import('./js/idb.js'); await idb.delMeta('rec'); await idb.clearChunks(); }); await page.reload(); }
      } catch (e) { n++; console.log(`${w} · ${v}: NO ${e.message.split('\n')[0]}`); await page.screenshot({ path: file }).catch(() => {}); }
    }
    for (const t of Object.values(tabs)) await t.ctx.close();
  }
  console.log(`${n} cose da guardare · schermate in ${OUT}`); await browser.close();
})().catch(e => { console.log(e); process.exit(1); });
