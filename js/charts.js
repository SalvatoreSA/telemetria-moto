// Grafici su canvas: velocità, piega e G lungo la distanza, con cursore condiviso.
// Il disegno (migliaia di punti) si fa una volta sola, e di nuovo solo se cambia la misura del
// riquadro; il cursore è un elemento sopra la tela che si sposta e basta. Così trascinare il dito
// sul grafico non ridisegna niente. Risoluzione al massimo doppia: a 3x la tela pesa più del doppio
// e a quella dimensione non si vede differenza.
import { ggProfile, GG_SECTORS } from './track.js';
import { ink } from './theme.js';
import { $t, LOCALE } from './i18n.js';

const css = n => ink(n.slice(2));
const DPR = () => Math.min(2, window.devicePixelRatio || 1);

// Disegni rimandati: uno per volta, dopo che la pagina è comparsa (una pagina con quattro grafici
// non blocca lo schermo tutta insieme).
const queue = [];
let queued = false;
function later(fn) {
  queue.push(fn);
  if (queued) return;
  queued = true;
  const next = () => requestAnimationFrame(() => setTimeout(() => {
    const f = queue.shift();
    if (f) f();
    if (queue.length) next(); else queued = false;
  }));
  next();
}

// tela della misura del riquadro (ridimensionata solo se serve: cambiare width la svuota e la rialloca)
function fit(cv, W, H) {
  const d = DPR(), w = Math.round(W * d), h = Math.round(H * d);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const c = cv.getContext('2d');
  c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, H);
  return c;
}
const fadeIn = el => { if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' }); };

// Tocco sul grafico: indice del punto sotto il dito, al massimo una volta per fotogramma.
function picker(el, x, geo, onCursor) {
  let left = 0, raf = 0, want = null;
  const at = clientX => {
    const g = geo();
    if (!g || !onCursor) return;
    const xv = Math.max(0, Math.min(1, (clientX - left - g.L) / g.pw)) * g.xmax;
    let lo = 0, hi = x.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (x[m] < xv) lo = m + 1; else hi = m; }
    want = lo;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; onCursor(want); });
  };
  const start = clientX => { left = el.getBoundingClientRect().left; at(clientX); };
  let dragging = false;
  // dito: eventi touch (passivi, così lo scorrimento verticale della pagina resta libero);
  // mouse e penna: eventi pointer
  el.addEventListener('touchstart', e => start(e.touches[0].clientX), { passive: true });
  el.addEventListener('touchmove', e => at(e.touches[0].clientX), { passive: true });
  el.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') { dragging = true; start(e.clientX); } });
  el.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !dragging) left = el.getBoundingClientRect().left; if (e.pointerType !== 'touch' && (dragging || e.pointerType === 'mouse')) at(e.clientX); });
  const up = () => { dragging = false; };
  window.addEventListener('pointerup', up);
  return () => { window.removeEventListener('pointerup', up); cancelAnimationFrame(raf); };
}

const niceStep = v => { const p = 10 ** Math.floor(Math.log10(v)), m = v / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
const num = (v, d) => (v || 0).toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });

// xLabel: testo in basso a destra (predefinito: distanza in km; '' per nessuno, e allora sotto non resta spazio); band: [x0, x1] zona evidenziata.
// min: valore da cui parte la scala (predefinito: zero o il minimo, se è sotto zero).
export function lineChart(box, { x, series, onCursor, yLabel, symmetric, xLabel, band, min }) {
  const cv = document.createElement('canvas');
  const line = document.createElement('i'); line.className = 'cur'; line.hidden = true;
  box.innerHTML = ''; box.append(cv, line);
  let cursor = null, geo = null, size = '', alive = true;
  const place = () => {
    if (!geo || cursor == null) { line.hidden = true; return; }
    line.hidden = false;
    line.style.transform = `translateX(${(geo.L + (x[cursor] / geo.xmax) * geo.pw).toFixed(1)}px)`;
  };
  const draw = () => {
    if (!alive) return;
    const W = box.clientWidth, H = box.clientHeight;
    if (W < 60 || H < 40 || size === W + 'x' + H) return;
    const first = !size;
    size = W + 'x' + H;
    const c = fit(cv, W, H);
    // l'unità di misura sta in una riga sua sopra il grafico: dentro, la linea le passerebbe sopra
    const L = 34, Rr = 6, T = yLabel ? 18 : 8, B = xLabel === '' ? 6 : 18, pw = W - L - Rr, ph = H - T - B;
    const xmax = x[x.length - 1] || 1;
    let ymin = Infinity, ymax = -Infinity;
    // valori mancanti (null o NaN): non contano per la scala e interrompono la linea
    for (const s of series) for (let i = 0; i < s.y.length; i++) { const v = s.y[i]; if (v == null || !isFinite(v)) continue; if (v < ymin) ymin = v; if (v > ymax) ymax = v; }
    if (!isFinite(ymin)) { ymin = 0; ymax = 1; }
    if (symmetric) { const m = Math.max(Math.abs(ymin), Math.abs(ymax), 1); ymin = -m; ymax = m; }
    else ymin = min ?? Math.min(0, ymin);
    if (ymax - ymin < 1e-6) ymax = ymin + 1;
    // righe su numeri tondi (1, 2, 5 e le loro decine): 0, 20, 40, 60, 80 e non 0, 21, 41, 62, 83
    const step = niceStep((ymax - ymin) / (H < 110 ? 2.5 : 4)), k0 = Math.ceil(ymin / step - 1e-9), k1 = Math.floor(ymax / step + 1e-9), dec = step < 1 ? (step < 0.1 ? 2 : 1) : 0;
    const X = v => L + (v / xmax) * pw, Y = v => T + ph - ((v - ymin) / (ymax - ymin)) * ph;
    const muted = css('--muted');
    if (band) { c.fillStyle = css('--hover'); c.fillRect(X(band[0]), T, X(band[1]) - X(band[0]), ph); }
    c.font = '11px Archivo, system-ui'; c.fillStyle = muted; c.strokeStyle = css('--line'); c.lineWidth = 1;
    for (let k = k0; k <= k1; k++) {
      const y = Y(k * step);
      c.beginPath(); c.moveTo(L, y); c.lineTo(W - Rr, y); c.stroke();
      c.textAlign = 'right'; c.fillText(num(k * step, dec), L - 5, y + 4);
    }
    if (symmetric) { c.strokeStyle = muted; c.beginPath(); c.moveTo(L, Y(0)); c.lineTo(W - Rr, Y(0)); c.stroke(); }
    c.textAlign = 'left'; if (yLabel) c.fillText(yLabel, L, 11);
    c.textAlign = 'right'; c.fillText(xLabel ?? num(xmax / 1000, xmax < 10000 ? 1 : 0) + ' km', W - Rr, H - 4);
    for (const s of series) {
      const xs = s.x || x;
      c.strokeStyle = s.color; c.lineWidth = s.width || 1.6; c.beginPath();
      const step = Math.max(1, Math.floor(s.y.length / (pw * 2)));
      let pen = false;
      for (let i = 0; i < s.y.length; i += step) {
        const v = s.y[i], xv = xs[i];
        if (v == null || !isFinite(v) || xv == null || !isFinite(xv)) { pen = false; continue; }
        const px = X(xv), py = Y(v); pen ? c.lineTo(px, py) : c.moveTo(px, py); pen = true;
      }
      c.stroke();
    }
    line.style.top = T + 'px'; line.style.height = ph + 'px';
    geo = { L, pw, xmax };
    place();
    if (first) fadeIn(cv);
  };
  const stop = picker(cv, x, () => geo, onCursor);
  let ready = false;
  const ro = new ResizeObserver(() => { if (ready) draw(); });
  ro.observe(box);
  later(() => { ready = true; draw(); });
  return {
    // fuori dal grafico (il dettaglio di una curva mostra solo qualche secondo): nessun cursore
    setCursor(i) { cursor = i >= 0 && i < x.length ? i : null; place(); },
    redraw() { size = ''; draw(); },
    destroy() { alive = false; ro.disconnect(); stop(); },
  };
}

// La piega di tutto il giro in una striscia: sinistra sopra, destra sotto, sui due massimi la tacca rossa. Ci si
// trascina il dito per scegliere il punto; sopra c'è un cursore vero, così si usa anche da tastiera.
export function leanRibbon(box, samples, cum, { onCursor, peaks = [] } = {}) {
  const cv = document.createElement('canvas'), line = document.createElement('i'), rng = document.createElement('input'), n = samples.length, end = cum[n - 1] || 1;
  Object.assign(rng, { type: 'range', min: 0, max: 1000, step: 1, value: 0 }); rng.setAttribute('aria-label', $t('Punto del giro')); box.classList.add('ribbon'); box.innerHTML = ''; box.append(cv, line, rng);
  let size = '', alive = true, raf = 0; const at = d => { let a = 0, b = n - 1; while (a < b) { const m = (a + b) >> 1; if (cum[m] < d) a = m + 1; else b = m; } return a; };
  const draw = () => {
    const W = box.clientWidth, H = box.clientHeight; if (!alive || W < 60 || size === W + 'x' + H) return; size = W + 'x' + H;
    const c = fit(cv, W, H), h = H - 14, mid = h / 2, L = new Float32Array(Math.ceil(W) + 1), R = new Float32Array(Math.ceil(W) + 1), X = d => d / end * W, top = Math.max(35, ...peaks.map(p => p.lean)), S = (mid - 4) / top;
    // ogni campione arriva fino al prossimo: in un giro corto i punti dello schermo sono più dei campioni, e la striscia usciva a righe
    for (let i = 0; i < n; i++) {
      if (samples[i].s < 10) continue; const l = Math.max(-top, Math.min(top, samples[i].l)), T = l < 0 ? L : R, a = Math.floor(X(cum[i])), b = i + 1 < n && samples[i + 1].t - samples[i].t < 3000 ? Math.floor(X(cum[i + 1])) : 0;
      for (let k = a; k < Math.max(a + 1, b); k++) T[k] = Math.max(T[k], Math.abs(l));
    }
    c.fillStyle = css('--left'); for (let k = 0; k < W; k++) if (L[k] > 1) c.fillRect(k, mid - L[k] * S, 1, L[k] * S);
    c.fillStyle = css('--right'); for (let k = 0; k < W; k++) if (R[k] > 1) c.fillRect(k, mid, 1, R[k] * S);
    c.fillStyle = css('--muted'); c.fillRect(0, mid - 0.5, W, 1);
    // tacche dei chilometri
    const km = end / 1000, st = [1, 2, 5, 10, 20, 50, 100, 200].find(v => km / v <= 6) || 500; c.font = '11px Archivo, system-ui'; c.textAlign = 'center';
    for (let v = st; v < km * 0.97; v += st) { c.fillRect(X(v * 1000), h, 1, 3); c.fillText(v + (v + st >= km * 0.97 ? ' km' : ''), X(v * 1000), H - 1); }
    c.fillStyle = css('--max'); for (const p of peaks) c.fillRect(X(cum[p.i]) - 4, mid + p.dir * p.lean * S - 1.5, 9, 3);
  };
  rng.oninput = () => { const i = at(rng.value / 1000 * end); if (!raf) raf = requestAnimationFrame(() => { raf = 0; onCursor?.(at(rng.value / 1000 * end)); }); line.style.left = cum[i] / end * 100 + '%'; };
  const ro = new ResizeObserver(draw); ro.observe(box); later(draw);
  return { setCursor(i) { line.style.left = cum[i] / end * 100 + '%'; if (document.activeElement !== rng) rng.value = cum[i] / end * 1000; }, setPeaks(p) { peaks = p; size = ''; draw(); }, destroy() { alive = false; ro.disconnect(); } };
}

// Cerchio G: G laterale (x) e longitudinale (y). Scala fissa (1,5 G) uguale per tutti i giri, così
// si confrontano a occhio. Densità a celle (più scuro dove si passa più tempo), bordo arancione =
// G usata davvero in ogni direzione (ggProfile), bordo giallo tratteggiato = giro di confronto.
// Il punto scelto è un pallino sopra la tela.
export function ggChart(box, samples, max = 1.5) {
  const prof = ggProfile(samples);
  let refEnv = null;
  const cv = document.createElement('canvas');
  const dot = document.createElement('i'); dot.className = 'cur-dot'; dot.hidden = true;
  box.innerHTML = ''; box.append(cv, dot);
  let cur = null, S = 0, alive = true;
  const EDGE = 17;                               // spazio attorno al cerchio per le scritte, che non finiscano sul bordo
  const place = () => {
    if (!S || !cur) { dot.hidden = true; return; }
    const r = S / 2 - EDGE;
    dot.hidden = false;
    dot.style.transform = `translate(${(S / 2 + (cur.gx / max) * r).toFixed(1)}px, ${(S / 2 - (cur.gy / max) * r).toFixed(1)}px)`;
  };
  const envPath = (c, env, cx, cy, r) => {
    c.beginPath();
    for (let k = 0; k <= GG_SECTORS; k++) {
      const a = -Math.PI + ((k % GG_SECTORS) + 0.5) * 2 * Math.PI / GG_SECTORS, e = Math.min(env[k % GG_SECTORS], max) / max * r;
      const x = cx + Math.cos(a) * e, y = cy - Math.sin(a) * e;
      k ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();
  };
  const draw = (force) => {
    if (!alive) return;
    const w = box.clientWidth;
    if (w < 60 || (w === S && !force)) return;
    const first = !S;
    S = w;
    cv.style.height = S + 'px';
    const c = fit(cv, S, S);
    const r = S / 2 - EDGE, cx = S / 2, cy = S / 2;
    c.strokeStyle = css('--line'); c.fillStyle = css('--muted'); c.font = '11px Archivo, system-ui'; c.textAlign = 'center';
    for (let g = 0.5; g <= max; g += 0.5) { c.beginPath(); c.arc(cx, cy, (g / max) * r, 0, 7); c.stroke(); c.textAlign = 'right'; c.fillText(num(g, 1), cx + (g / max) * r - 3, cy + 12); c.textAlign = 'center'; }
    c.beginPath(); c.moveTo(cx - r, cy); c.lineTo(cx + r, cy); c.moveTo(cx, cy - r); c.lineTo(cx, cy + r); c.stroke();
    c.fillText($t('accelera'), cx, EDGE - 6); c.fillText($t('frena'), cx, S - 4);
    c.textAlign = 'left'; c.fillText($t('sx'), 0, cy + 4); c.textAlign = 'right'; c.fillText($t('dx'), S, cy + 4);
    // quadranti: dove si combinano piega e freno/gas
    c.font = '10px Archivo, system-ui';
    const q = r * 0.86;
    for (const [t, y] of [[$t('gas in piega'), cy - q], [$t('freno in piega'), cy + q + 7]]) { c.textAlign = 'left'; c.fillText(t, 0, y); c.textAlign = 'right'; c.fillText(t, S, y); }
    // densità: celle da ~0,05 G, trasparenza in scala logaritmica del numero di campioni
    const N = Math.max(20, Math.round(r / 5)), cell = r / N, cnt = new Map();
    let top = 1;
    for (let j = 0; j < prof.pts.length; j += 2) {
      const ix = Math.round(prof.pts[j] / max * N), iy = Math.round(prof.pts[j + 1] / max * N);
      if (ix * ix + iy * iy > N * N) continue;
      const key = ix * 4096 + iy, v = (cnt.get(key) || 0) + 1;
      cnt.set(key, v); if (v > top) top = v;
    }
    const lt = Math.log(1 + top);
    c.fillStyle = css('--text');
    for (const [key, v] of cnt) {
      const ix = Math.round(key / 4096), iy = key - ix * 4096;
      c.globalAlpha = 0.12 + 0.88 * Math.log(1 + v) / lt;
      c.fillRect(cx + ix * cell - cell / 2, cy - iy * cell - cell / 2, cell, cell);
    }
    c.globalAlpha = 1; c.lineJoin = 'round';
    if (refEnv) { c.strokeStyle = css('--ghost'); c.lineWidth = 1.5; c.setLineDash([4, 4]); envPath(c, refEnv, cx, cy, r); c.setLineDash([]); }
    c.strokeStyle = css('--max'); c.lineWidth = 2; envPath(c, prof.env, cx, cy, r);
    c.lineWidth = 1;
    place();
    if (first) fadeIn(cv);
  };
  let ready = false;
  const ro = new ResizeObserver(() => { if (ready) draw(); });
  ro.observe(box);
  later(() => { ready = true; draw(); });
  return {
    inLean: prof.inLean,
    set(p) { cur = p; place(); },
    // giro di confronto: solo il suo bordo, sulla stessa scala
    setRef(s) { refEnv = s ? ggProfile(s).env : null; if (ready) draw(true); },
    destroy() { alive = false; ro.disconnect(); },
  };
}

// Molla smorzata (senza rimbalzi) che porta i valori mostrati verso l'ultimo dato: la velocità
// del movimento resta continua anche quando arriva un dato nuovo a metà corsa, come un ago vero
// (una transizione CSS ripartirebbe da ferma a ogni campione, a scatti). Si ferma da sola quando
// è arrivata; con "riduci movimento" o la pagina nascosta salta direttamente al valore.
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export function follower(apply, w = 28) {
  let x = null, v = null, tgt = null, raf = 0, t0 = 0;
  const step = now => {
    let dt = Math.min(0.1, (now - t0) / 1000), moving = false;
    t0 = now;
    for (; dt > 1e-4; dt -= 0.008) {
      const h = Math.min(0.008, dt);
      for (let i = 0; i < x.length; i++) { v[i] += (w * w * (tgt[i] - x[i]) - 2 * w * v[i]) * h; x[i] += v[i] * h; }
    }
    for (let i = 0; i < x.length; i++) if (Math.abs(tgt[i] - x[i]) > 0.02 || Math.abs(v[i]) > 0.05) moving = true;
    if (!moving) { x = tgt.slice(); v.fill(0); }
    apply(x);
    raf = moving ? requestAnimationFrame(step) : 0;
  };
  return {
    set(t) {
      tgt = [].concat(t);
      if (x === null || x.length !== tgt.length || reduceMotion() || document.hidden) {
        cancelAnimationFrame(raf); raf = 0; x = tgt.slice(); v = tgt.map(() => 0); apply(x); return;
      }
      if (!raf) { t0 = performance.now(); raf = requestAnimationFrame(step); }
    },
  };
}

// Indicatore di piega per il cruscotto (SVG), da strumento da pista: un arco largo e basso fatto di
// segmenti da 2,5° (da 60° a sinistra a 60° a destra) che si accendono dal centro verso il lato
// della piega, l'ultimo acceso in bianco; scala ogni 10°, il valore grande al centro e le due tacche
// rosse del massimo del giro, appena fuori dall'arco.
const GCX = 100, GCY = 128, SEG = 2.5;
const GP = (a, r) => [GCX + r * Math.sin(a * Math.PI / 180), GCY - r * Math.cos(a * Math.PI / 180)];
const pt = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`;
export function leanGaugeSVG() {
  let t = '';
  for (let k = 0; k < 24; k++) for (const sg of [-1, 1]) {
    const a0 = sg * k * SEG, a1 = sg * (k + 1) * SEG, g = 0.45 * sg;
    // segmenti un po' più spessi verso i 60°: la piega forte "pesa" di più, come la zona alta di un contagiri
    const r1 = 112, r0 = 97 - k * 0.32;
    t += `<polygon class="sg ${sg < 0 ? 'l' : 'r'}" data-a="${(a1).toFixed(1)}" points="${pt(GP(a0 + g, r0))} ${pt(GP(a0 + g, r1))} ${pt(GP(a1 - g, r1))} ${pt(GP(a1 - g, r0))}"/>`;
  }
  for (let a = -60; a <= 60; a += 10) {
    const big = a % 30 === 0, [x1, y1] = GP(a, 86), [x2, y2] = GP(a, big ? 79 : 83);
    t += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="gt${big ? ' big' : ''}"/>`;
    if (a && a % 20 === 0) { const [x, y] = GP(a, 72); t += `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" class="gl">${Math.abs(a)}</text>`; }
  }
  const mx = id => `<line id="${id}" class="lgMax" x1="${GCX}" y1="${GCY - 114}" x2="${GCX}" y2="${GCY - 125}" stroke="var(--max)" stroke-width="4" visibility="hidden"/>`;
  return `<svg class="gauge" viewBox="0 0 200 132" aria-hidden="true">${t}
    ${mx('lgMxL')}${mx('lgMxR')}
    <path id="lgGh" class="lgGh" d="M${GCX - 5} ${GCY - 88}h10l-5 -8z" visibility="hidden"/>
    <text id="lgTxt" x="${GCX}" y="122" text-anchor="middle" class="gv">0°</text>
  </svg>`;
}
export function setLeanGauge(root, deg) {
  const a = Math.round(Math.max(-65, Math.min(65, deg)) * 4) / 4;
  // stesso angolo (al quarto di grado) del campione prima: niente da ridisegnare
  const svg = root.querySelector('.gauge');
  if (!svg || svg._lean === a) return;
  svg._lean = a;
  if (!svg._f) {
    const segs = [...svg.querySelectorAll('.sg')].map(e => ({ e, a: +e.dataset.a, base: e.getAttribute('class'), c: '' }));
    svg._f = follower(([v]) => {
      // acceso se la piega ha superato metà del segmento; l'ultimo acceso è la punta
      let tip = null;
      for (const s of segs) {
        const on = s.a < 0 ? v <= s.a + SEG / 2 : v >= s.a - SEG / 2;
        if (on && (!tip || Math.abs(s.a) > Math.abs(tip.a))) tip = s;
        s.on = on;
      }
      for (const s of segs) {
        const c = s.base + (s.on ? (s === tip ? ' on tip' : ' on') : '');
        if (s.c !== c) { s.c = c; s.e.setAttribute('class', c); }
      }
    });
  }
  svg._f.set(a);
  const txt = `${Math.round(Math.abs(a))}°`, te = svg.querySelector('#lgTxt');
  if (te.textContent !== txt) te.textContent = txt;
}
// Massimi del giro (gradi, positivi): tacche rosse che restano dove sono arrivate
export function setLeanMax(root, maxL, maxR) {
  for (const [id, v] of [['#lgMxL', -maxL], ['#lgMxR', maxR]]) {
    const e = root.querySelector(id), a = Math.round(Math.max(-60, Math.min(60, v)));
    if (!e || e._a === a) continue;
    e._a = a;
    e.setAttribute('visibility', Math.abs(a) >= 1 ? 'visible' : 'hidden');
    e.style.transform = `rotate(${a}deg)`;
  }
}

// Piega del fantasma (gradi col segno, null per toglierla): una punta viola appena dentro l'arco
export function setLeanGhost(root, deg) {
  const e = root.querySelector('#lgGh');
  if (!e) return;
  const a = deg == null ? null : Math.round(Math.max(-60, Math.min(60, deg)) * 2) / 2;
  if (e._a === a) return;
  if ((a == null) !== (e._a == null) || e._a === undefined) e.setAttribute('visibility', a == null ? 'hidden' : 'visible');
  e._a = a;
  if (a == null) return;
  if (!e._f) e._f = follower(([v]) => { e.style.transform = `rotate(${v.toFixed(1)}deg)`; });
  e._f.set(a);
}
