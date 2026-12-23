// Il cruscotto su ogni schermo: telefoni piccoli, dentro il browser con le sue barre, girati, col fantasma, in gruppo, in diretta.
//   node test/cruscotto.cjs [cartella]      controlla che velocità, piega, massimi e pulsante per fermare si vedano interi e non si coprano
// Non usa il database né i sensori: disegna lo strumento coi suoi file veri e misura. Con una cartella salva anche le schermate.
// Serve il sito su :8080 (python3 -m http.server 8080 --bind 127.0.0.1) o BASE=…
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080/', OUT = process.argv[2];
const SIZES = ['320x460', '320x568', '360x560', '375x553', '390x664', '390x844', '568x250', '640x280', '667x331', '740x340', '844x340', '844x390', '932x430'];
const talk = '<button class="btn sm" id="talk" data-radio="live"><svg viewBox="0 0 24 24"></svg><span>In linea</span></button>', link = '<button class="btn sm" id="shareLink"><svg viewBox="0 0 24 24"></svg><span>Link</span></button>';
const bar = live => `<span><i class="dot"></i><span id="gpsTxt">GPS ±5 m</span></span><span class="num" id="clock">1:24:07</span><span id="liveTxt"><span class="pill">Mi calibro 3/8</span>${live ? ' <span class="pill live">Live</span>' : ''}</span>`;
const hold = t => `<button class="hold" id="stop"><i></i><span>${t}</span></button>`;
const KINDS = {
  solo: { mode: 'Solo', bar: bar(), acts: hold('Tieni premuto per fermare') },
  fantasma: { mode: 'Solo', bar: bar(), acts: hold('Tieni premuto per fermare'), ghost: true },
  link: { mode: 'Solo', bar: bar(1), acts: link + talk + hold('Tieni per fermare') },
  gruppo: { mode: 'Gruppo', bar: bar(1), acts: talk + hold('Tieni per fermare'), ghost: true, grp: true },
  diretta: { mode: 'Diretta', bar: '<span><i class="dot"></i><span id="who">Marta</span></span><span class="num" id="clock">1:24:07</span><span><a class="pill" href="#/">Chiudi</a></span>', acts: `<p class="small fstate" id="st">Aggiornato adesso</p>${talk}<a class="btn" id="nav">Portami lì</a>`, follow: true },
};

(async () => {
  const b = await chromium.launch(), p = await b.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/prova-cruscotto', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="it"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="css/app.css"><link rel="stylesheet" href="vendor/leaflet/leaflet.css"><body>' }));
  await p.goto(BASE + 'prova-cruscotto'); await p.evaluate(() => document.fonts.load('800 40px Archivo', '0'));
  let n = 0, bad = 0;
  for (const s of SIZES) {
    const [width, height] = s.split('x').map(Number); await p.setViewportSize({ width, height });
    for (const [k, o] of Object.entries(KINDS)) {
      const out = await p.evaluate(async o => {
        const { cockpitHTML, cockpitUI } = await import('./js/cockpit.js');
        document.querySelector('.dash')?.remove();
        const d = document.createElement('div'); d.className = 'dash' + (o.ghost ? ' has-gh' : '') + (o.grp ? ' has-grp' : '') + (o.follow ? ' follow' : ''); d.style.animation = 'none'; d.innerHTML = cockpitHTML(o); document.body.append(d);
        d.classList.toggle('land', innerWidth > innerHeight && innerHeight <= 560);
        const ui = cockpitUI(d); ui.frame(128, 47.6, .92, -.41); ui.stats({ maxL: 48, maxR: 51, vmax: 187, gmax: 1.12, dist: 128400 });
        const g = d.querySelector('#ghost'); if (g) { g.classList.remove('off'); d.querySelector('#ghGap').textContent = '+12,4'; d.querySelector('#ghCv').innerHTML = '<span class="gh"><small>Fantasma</small><b>44° · 71</b></span><span class="ok"><small>Tu</small><b>48° · 74</b></span>'; }
        await new Promise(r => setTimeout(r, 120));
        const box = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, all = q => [...d.querySelectorAll(q)].filter(e => { const r = box(e); return r.w > 0 && r.h > 0 && getComputedStyle(e).visibility !== 'hidden'; });
        const name = e => (e.id ? '#' + e.id : e.className && typeof e.className === 'string' ? '.' + e.className.split(' ').join('.') : e.tagName.toLowerCase()) + ' «' + (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 24) + '»', out = [];
        const must = { '.speed b': 'velocità', '.gauge': 'arco della piega', '.mx.l span': 'massimo a sinistra', '.mx.r span': 'massimo a destra', '#clock': 'tempo', '.bar .dot': 'segnale', ...(o.follow ? { '#nav': 'pulsante per raggiungerlo' } : { '#stop': 'pulsante per fermare' }), ...(o.ghost ? { '#ghGap': 'distacco dal fantasma' } : {}) };
        for (const [q, t] of Object.entries(must)) {
          const e = all(q)[0]; if (!e) { out.push(`manca: ${t}`); continue; }
          const r = box(e), m = Math.max(-r.l, -r.t, r.r - innerWidth, r.b - innerHeight); if (m > 1) out.push(`${t}: fuori dallo schermo di ${Math.round(m)} px`);
          for (let c = e.parentElement; c && c !== d; c = c.parentElement) { const s = getComputedStyle(c); if (s.clipPath === 'none' && s.overflow === 'visible') continue; const q = box(c), x = Math.max(q.l - r.l, q.t - r.t, r.r - q.r, r.b - q.b); if (x > 1) out.push(`${t}: tagliato di ${Math.round(x)} px`); }
        }
        for (const e of all('.acts button, .acts a')) { const r = box(e); if (r.h < 44 || r.w < 44) out.push(`piccolo da toccare: ${name(e)} ${Math.round(r.w)}×${Math.round(r.h)}`); }
        // niente si copre: le parti fra loro, e i massimi sulle parti vicine e sui numeri dell'arco
        const parts = all('.dash > .bar, .dash > .lean, .dash > .mid, .dash > .ghrow, .dash > .road, .dash > .acts'), hit = (a, b, k = 2) => { const x = Math.min(a.r, b.r) - Math.max(a.l, b.l), y = Math.min(a.b, b.b) - Math.max(a.t, b.t); return x > k && y > k ? `${Math.round(x)}×${Math.round(y)}` : ''; };
        parts.forEach((a, i) => parts.slice(i + 1).forEach(c => { const h = hit(box(a), box(c)); if (h) out.push(`si coprono: ${name(a).split(' ')[0]} e ${name(c).split(' ')[0]} ${h}`); }));
        for (const m of all('.mx span, .mx small')) { if (parseFloat(getComputedStyle(m).fontSize) < 1) continue; for (const c of [...all('.gauge text'), ...parts.filter(x => !x.contains(m))]) { const h = hit(box(m), box(c)); if (h) out.push(`si coprono: ${name(m)} e ${name(c)} ${h}`); } }
        for (const e of all('#clock, .info span')) if (e.scrollWidth > e.clientWidth + 1) out.push(`tagliato: ${name(e)}`);
        for (const e of all('.info b, .gh-cv b, .hold span, .btn span, .pill')) if (e.scrollWidth > e.parentElement.clientWidth + 1) out.push(`non ci sta: ${name(e)}`);
        return out;
      }, o);
      n++; bad += out.length; if (out.length) console.log(`${s} ${k}\n   ${out.join('\n   ')}`);
      if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await p.screenshot({ path: path.join(OUT, `${s}-${k}.png`) }); }
    }
  }
  if (errs.length) { bad += errs.length; console.log(errs.join('\n')); }
  console.log(`${n} cruscotti · ${bad ? bad + ' difetti' : 'tutto intero e niente si copre'}`); await b.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.log(e); process.exit(1); });
