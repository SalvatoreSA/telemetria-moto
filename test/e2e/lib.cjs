// Attrezzi comuni delle prove nel browser (ogni parte è un file di questa cartella, si lancia da test/e2e.cjs).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://localhost:8080/';
const SS = process.env.SHOTS || null; if (SS) fs.mkdirSync(SS, { recursive: true });
// zone riservate di iPhone a tutto schermo: tacca in alto e barra in basso, tacca di lato in orizzontale
const SAFE = process.env.SAFE ? `:root{--env-t:47px!important;--env-b:34px!important}
@media (orientation: landscape){:root{--env-t:0px!important;--env-b:21px!important;--env-l:47px!important;--env-r:47px!important}}` : null;
const RAD = Math.PI / 180, PASS = 'provaprova1', sleep = ms => new Promise(r => setTimeout(r, ms));
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const MIC = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'];

// FINTA=1, una lingua che non esiste: il telefono è in inglese, e il dizionario inglese arriva con tutte le lettere cambiate («Ñëŵ řïđë»). Chi è
// scritto ancora con le lettere di sempre non è passato da $t, e in un'altra lingua si leggerebbe in italiano: lo dice words().
const FINTA = !!process.env.FINTA, ABC = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', XYZ = 'äƀçđëƒğħïĵķłɱñöþʠřšŧüṽŵẋÿžÄƁÇĐËƑĞĦÏĴĶŁṀÑÖÞɊŘŠŦÜṼŴẊŸŽ';
const fake = s => s.replace(/<[^>]*>|&#?\w+;|\{\d+\}|[a-zA-Z]/g, c => (c.length > 1 ? c : XYZ[ABC.indexOf(c)])), plain = s => s.replace(/[^\x00-\x7f]/g, c => (XYZ.includes(c) ? ABC[XYZ.indexOf(c)] : c));
// quello che resta com'è in ogni lingua: nomi propri, sigle, i nomi delle strade (dal catalogo) e i titoli scritti dalle prove (…prova)
let fixed = null; const SAME = /zz_e2\w*|localhost\S*|https?:\S+|Piega|OpenStreetMap|OpenFreeMap|OpenMapTiles|Open-Meteo|Mapterhorn|Google Maps|Waze|Italiano|English|Deutsch|Français|Español|km\/h|\bmin\b|\bGP[SX]\b|Tocca Tutto|\bMoto\b|\bprova\b|\S+ da toccare|Lo stesso, piano|Domenica in Mugello|Dopo il lavoro|Giro di prova|La mia moto|Pilota Prova|Firenze|(Janu|Febru)ary|March|April|\bMay\b|June|July|August|(Septem|Octo|Novem|Decem)ber|\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/g;
const strip = x => { fixed ||= [...new Set(JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/strade/indice.json'))).strade.flatMap(r => r.slice(2, 5)).filter(Boolean))].sort((a, b) => b.length - a.length); for (const n of fixed) if (x.includes(n)) x = x.split(n).join(' '); return x.replace(SAME, ' '); };

let fails = 0, count = 0;
const errs = [], users = [], pages = new Map(), hanging = new Map();     // hanging: le richieste nostre ancora senza risposta, con l'ora di partenza
const ok = (label, v, extra = '') => { count++; if (!v) fails++; console.log(`${v ? 'OK  ' : 'FAIL'} ${label}${extra !== '' ? '  ·  ' + String(extra).replace(/\s+/g, ' ').slice(0, 220) : ''}`); return !!v; };
const flat = s => (s || '').replace(/\s+/g, ' ').trim();

// Contano gli errori del codice e le richieste fallite del sito e di Supabase (non quelle che cadono perché la
// prova toglie la rete o cambia pagina). Mappe, meteo e nomi dei posti no: in alcuni ambienti di prova sono
// bloccati, e l'app deve funzionare lo stesso.
const OURS = u => u.startsWith(BASE) || /\.supabase\.co\//.test(u);
function watch(page, who, allow) {
  pages.set(who, page);
  page.on('request', r => OURS(r.url()) && !/realtime/.test(r.url()) && hanging.set(r, [who, Date.now()])); for (const e of ['requestfinished', 'requestfailed']) page.on(e, r => hanging.delete(r));
  page.on('pageerror', e => errs.push(`${who}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource|WebSocket connection/.test(m.text()) && !(allow && allow.test(m.text()))) errs.push(`${who}: ${m.text().slice(0, 200)}`); });
  page.on('requestfailed', r => { if (OURS(r.url()) && !/ERR_ABORTED|ERR_INTERNET_DISCONNECTED/.test(r.failure()?.errorText || '') && !(allow && allow.test(r.url()))) errs.push(`${who}: non riuscita ${r.url()} ${r.failure()?.errorText}`); });
  // un file del sito rifiutato una volta (GitHub Pages: 503 nei minuti dopo una pubblicazione) e poi arrivato si scrive, ma non è un errore
  const late = new Map();
  page.on('response', r => {
    const u = r.url(); if (!OURS(u) || (allow && allow.test(u))) return;
    if (r.status() >= 400) { const m = `${who}: HTTP ${r.status()} ${u}`; errs.push(m); if (r.status() === 503 && u.startsWith(BASE)) late.set(u, m); }
    else if (late.has(u)) { errs.splice(errs.indexOf(late.get(u)), 1); late.delete(u); console.log(`NOTA il sito ha rifiutato una volta ${u}, poi l'ha dato`); }
  });
}

async function fakeLang(ctx) {
  const d = (await import(path.join(__dirname, '../../js/lang/en.js'))).default, body = 'export default ' + JSON.stringify(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, fake(v)])));
  await ctx.route('**/js/lang/en.js*', r => r.fulfill({ contentType: 'text/javascript', body }));
  await ctx.addInitScript(() => {      // anche ciò che si disegna e ciò che si dice a voce
    const s = window.__scritte = new Set(), P = CanvasRenderingContext2D.prototype, f = P.fillText; P.fillText = function (x, ...a) { s.add(String(x)); return f.call(this, x, ...a); };
    if (window.speechSynthesis) { const k = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = u => { s.add(u.text); k(u); }; }
  });
}
// parole con le lettere di sempre nella pagina com'è adesso: quelle che si leggono, quelle per chi usa la voce del telefono, quelle disegnate
const plainWords = page => (FINTA ? page.evaluate(() => {
  const out = [], put = (x, e) => { x = (x || '').replace(/\s+/g, ' ').trim(); if (/[a-z]{3}/i.test(x)) out.push([x, e]); }, off = '.leaflet-container, .leaflet-control, script, style, [data-old], svg style';
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const e = w.currentNode.parentElement; if (e && !e.closest(off) && e.getClientRects().length) put(w.currentNode.data, e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '')); }
  for (const e of document.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) if (!e.closest(off)) for (const a of ['aria-label', 'title', 'placeholder', 'alt']) put(e.getAttribute(a), a);
  for (const x of window.__scritte || []) put(x, 'disegno o voce'); return document.documentElement.lang === 'en' ? out : [];
}).then(L => L.filter(([x]) => /[a-z]{3}/i.test(strip(x)))).catch(() => []) : Promise.resolve([]));

// Un telefono (o un computer, con pc) con la sua pagina. allow: indirizzi o messaggi che in questa prova possono fallire.
async function open(browser, { who = 'telefono', pc = false, state, geo = { latitude: 45, longitude: 9 }, allow, extra = {} } = {}) {
  const ctx = await browser.newContext({
    viewport: pc ? { width: 1440, height: 900 } : { width: 390, height: 844 }, hasTouch: !pc, isMobile: !pc, locale: FINTA ? 'en-GB' : process.env.LINGUA || 'it-IT',
    permissions: ['geolocation', ...(pc ? [] : ['accelerometer', 'gyroscope'])], geolocation: { accuracy: 5, ...geo }, storageState: state, ...(FINTA ? { serviceWorkers: 'block' } : {}), ...extra,
  });
  if (FINTA) await fakeLang(ctx);
  if (!pc) await ctx.addInitScript(() => Object.defineProperty(window, 'orientation', { configurable: true, get: () => window.__ang || 0 }));  // verso dello schermo: 0 dritto, 90/270 girato
  // Schermo acceso (js/awake.js) con la regola di Safari: il primo sì solo dentro un tocco, poi anche da solo; a pagina nascosta si
  // perde. Il browser senza schermo direbbe sempre di no. __schermo: i blocchi attivi; __schermoNo: li rifiuta tutti.
  if (!pc) await ctx.addInitScript(() => {
    let yes = false; const held = window.__schermo = [];
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
      if (window.__schermoNo || document.visibilityState !== 'visible' || !(yes ||= navigator.userActivation.isActive)) throw new DOMException('Permission was denied', 'NotAllowedError');
      const l = Object.assign(new EventTarget(), { released: false, release: async () => { if (l.released) return; l.released = true; held.splice(held.indexOf(l), 1); l.dispatchEvent(new Event('release')); } });
      held.push(l); return l;
    } } });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') [...held].forEach(l => l.release()); });
  });
  if (SAFE && !pc) await ctx.addInitScript(css => addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }), SAFE);
  if (process.env.SCURO) await ctx.addInitScript(() => { try { localStorage.setItem('piega_tema', 'scuro'); } catch {} });
  const page = await ctx.newPage(); watch(page, who, allow);
  // cambio pagina: quella di prima si segna, così sel si cerca solo in quella nuova
  const go = async (hash, sel, ms = 0) => {
    const same = page.url() === BASE + hash; await page.evaluate(() => { for (const e of document.querySelector('#app')?.children || []) e.dataset.old = 1; }).catch(() => {});
    if (same) await page.reload(); else await page.goto(BASE + hash);
    if (sel) await page.waitForFunction(q => [...document.querySelectorAll(q)].some(e => !e.closest('[data-old]')), sel, { timeout: 25000 });
    if (ms) await sleep(ms);
  };
  const shot = async (name, full) => {
    if (!SS) return;
    // la pagina scorre dentro #app: per la foto intera lo si stende per un attimo
    if (full) await page.addStyleTag({ content: 'html,body{overflow:visible!important;height:auto!important}html{position:relative}#app{position:static!important;overflow:visible!important}.has-nav #app{margin-left:var(--side,0)!important}.nav{position:absolute!important}@media(min-width:960px),(orientation:landscape){.nav{bottom:auto!important;height:100vh}}.stick,.tabs,.gobar{position:static!important}' }).then(h => h.evaluate(e => { e.id = 'shotfull'; }));
    await page.screenshot({ path: path.join(SS, name + '.png'), fullPage: !!full });
    if (full) await page.evaluate(() => document.getElementById('shotfull')?.remove());
  };
  // telefono girato in orizzontale, poi di nuovo dritto
  const shotLand = async name => {
    if (!SS) return;
    await page.setViewportSize({ width: 844, height: 390 }); await sleep(700); await page.screenshot({ path: path.join(SS, name + '.png') });
    await page.setViewportSize({ width: 390, height: 844 }); await sleep(400);
  };
  const text = async sel => flat(await page.textContent(sel).catch(() => ''));
  const texts = async sel => (await page.$$eval(sel, e => e.map(x => x.textContent))).map(flat);
  const close = async () => { await page.click('.sheet [data-close]'); await page.waitForSelector('.sheet', { state: 'detached', timeout: 5000 }); };
  const download = async click => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), click()]); return { name: d.suggestedFilename(), path: await d.path() }; };
  return { ctx, page, go, shot, shotLand, text, texts, close, download, who, words: () => plainWords(page) };
}

// Utente di prova nuovo, dalla pagina di accesso. Restituisce nome utente e codice di recupero.
let nth = 0;
async function signup(t, display) {
  const user = `zz_e2${process.env.PART?.[0] || 'x'}${++nth}_${Date.now().toString(36)}`, { page } = t; users.push(user);
  await t.go('', '#af'); await page.click('[data-m=signup]');
  await page.fill('#u', user); if (display) await page.fill('#dn', display); await page.fill('#p', PASS); await page.click('#af button.primary');
  await page.waitForSelector('.sheet .code', { timeout: 25000 }); const code = await t.text('.sheet .code');
  await page.click('#done'); await page.waitForSelector('.hero', { timeout: 25000 });
  return { user, code };
}

// Sensori finti: telefono verticale sul manubrio, imbardata impostabile (attorno all'asse y del telefono; il
// giroscopio dà alpha, beta, gamma attorno a x, y, z come i telefoni veri). A pagina nascosta niente eventi.
const sensors = page => page.evaluate(() => {
  window.__sim = { yaw: 0 };
  setInterval(() => document.visibilityState !== 'hidden' && window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
    accelerationIncludingGravity: { x: 0, y: 9.81, z: 0 }, acceleration: { x: 0, y: 0, z: 0 },
    rotationRate: { alpha: 0, beta: window.__sim.yaw, gamma: 0 }, interval: 20 })), 20);
});
// cerchio verso destra di raggio R (m) a v (m/s), da 45° N 9° E: dove si è dopo t secondi
const circle = (R, v, la0 = 45, lo0 = 9) => t => { const th = v / R * t, dn = R * Math.cos(th) - R, de = R * Math.sin(th); return { latitude: la0 + dn / 111320, longitude: lo0 + de / (111320 * Math.cos(la0 * RAD)), accuracy: 5 }; };
// «Stop» si tiene premuto
async function hold(page, sel) {
  const b = await (await page.$(sel)).boundingBox();
  await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await sleep(1800); await page.mouse.up();
}

// Giro già fatto, salvato con le funzioni dell'app e caricato. o: { title, ago (s), visibility } e una fra
// { v, n } (cerchio di 100 m a v m/s, n campioni) e { road, v, rev } (lungo una strada del catalogo: id, oppure
// { lat, lon } per la più bella lì attorno). Restituisce { id, road, name }.
const saveRide = (page, o) => page.evaluate(async o => {
  const api = await import('./js/api.js'), RAD = Math.PI / 180, S = []; let road = null, name = null;
  if (o.road) {
    const X = await import('./js/roads.js'), { list, byId } = await X.loadRoads(), r = typeof o.road === 'string' ? byId.get(o.road) : X.near(list, o.road.lat, o.road.lon, 40, 'best').map(q => q.r).find(q => q.km > 4 && q.km < 11);
    await X.roadLine(r); road = r.id; name = X.roadName(r);
    const L0 = o.rev ? r.line.slice().reverse() : r.line, kx = 111320 * Math.cos(L0[0][0] * RAD), ky = 110540, P = [];
    // un punto ogni 2 m, linea ammorbidita su una ventina di metri, piega da velocità e raggio
    for (let i = 1; i < L0.length; i++) { const a = [L0[i - 1][1] * kx, L0[i - 1][0] * ky], b = [L0[i][1] * kx, L0[i][0] * ky], d = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(d / 2)); for (let j = 0; j < k; j++) P.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
    const soft = (A, w) => A.map((_, i) => { let x = 0, y = 0, n = 0; for (let j = Math.max(0, i - w); j <= Math.min(A.length - 1, i + w); j++) { x += A[j][0]; y += A[j][1]; n++; } return [x / n, y / n]; });
    const Q = soft(soft(P, 5), 5), h = i => { const a = Q[Math.max(0, i - 3)], b = Q[Math.min(Q.length - 1, i + 3)]; return Math.atan2(b[0] - a[0], b[1] - a[1]); };
    let d = 0, t = 0;
    while (d < (Q.length - 2) * 2) {
      const i = Math.floor(d / 2); let u = h(Math.min(Q.length - 1, i + 4)) - h(Math.max(0, i - 4)); if (u > Math.PI) u -= 2 * Math.PI; if (u < -Math.PI) u += 2 * Math.PI;
      const K = u / 16, v = Math.min(o.v || 15, Math.sqrt(0.5 * 9.81 / Math.max(1e-4, Math.abs(K)))), g = v * v * K / 9.81;
      S.push({ t, la: Q[i][1] / ky, lo: Q[i][0] / kx, s: v * 3.6, l: Math.atan(g) / RAD, k: Math.atan(g) / RAD, gx: g, gy: 0, al: 300 }); d += v / 10; t += 100;
    }
  } else {
    const R = 100, w = o.v / R, g = o.v * w / 9.81;
    for (let i = 0; i < o.n; i++) { const th = w * i / 10; S.push({ t: i * 100, la: 45 + (R * Math.cos(th) - R) / 111320, lo: 9 + R * Math.sin(th) / (111320 * Math.cos(45 * RAD)), s: o.v * 3.6, l: Math.atan(g) / RAD, k: Math.atan(g) / RAD, gx: g, gy: 0, al: 100 }); }
  }
  const id = crypto.randomUUID(), bike_id = o.bike ? (await api.garage())[0]?.id : null;
  await api.saveRide({ id, t0: Date.now() - (o.ago || 3600) * 1000, samples: S, title: o.title, visibility: o.visibility || 'private', bike_id });
  // il caricamento va da solo in sottofondo: si aspetta che sia finito
  for (let i = 0; i < 60 && (await api.myPending()).some(p => p.id === id); i++) await new Promise(r => setTimeout(r, 500));
  return { id, road, name };
}, o);

// Una parte delle prove: apre il browser, prova, chiude; se si rompe a metà fotografa le pagine aperte.
async function part(fn, { args = [] } = {}) {
  const t0 = Date.now(), name = process.env.PART || path.basename(process.argv[1], '.cjs');
  const browser = await chromium.launch({ args, proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost' } : undefined });
  try { await fn(browser); } catch (e) {
    ok('la prova arriva in fondo', false, e.message.split('\n')[0] + ' ' + ((e.stack || '').match(/e2e\/\w+\.cjs:\d+/g) || []).filter(x => !/lib/.test(x)).slice(0, 2).join(' '));
    for (const [who, p] of pages) if (SS && !p.isClosed()) await p.screenshot({ path: path.join(SS, `rotta-${name}-${who}.png`) }).catch(() => {});
    for (const [who, p] of pages) if (!p.isClosed()) console.log(`     ${who}: ${p.url()} · ${flat(await p.textContent('body').catch(() => '')).slice(0, 160)}`);
    // una pagina ferma per colpa della rete si riconosce da qui
    for (const [r, [who, at]] of hanging) if (Date.now() - at > 3000) console.log(`     ${who}: senza risposta da ${Math.round((Date.now() - at) / 1000)} s ${r.method()} ${r.url().slice(0, 130)}`);
  }
  ok('nessun errore nelle pagine', !errs.length, errs.slice(0, 6).join(' | '));
  console.log(`— ${name}: ${count - fails}/${count} in ${Math.round((Date.now() - t0) / 1000)} s · utenti ${users.join(', ') || 'nessuno'}`);
  await browser.close(); process.exit(fails ? 1 : 0);
}
module.exports = { FINTA, plain, BASE, SS, PASS, GL, MIC, ok, flat, sleep, open, signup, sensors, circle, hold, saveRide, part, errs, users, watch };
