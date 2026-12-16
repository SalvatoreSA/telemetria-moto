// Grafici su canvas: velocità, piega e G lungo la distanza, con cursore condiviso.
// Il disegno (migliaia di punti) si fa una volta sola, e di nuovo solo se cambia la misura del
// riquadro; il cursore è un elemento sopra la tela che si sposta e basta. Così trascinare il dito
// sul grafico non ridisegna niente. Risoluzione al massimo doppia: a 3x la tela pesa più del doppio
// e a quella dimensione non si vede differenza.
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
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

export function lineChart(box, { x, series, onCursor, yLabel, symmetric }) {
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
    const L = 34, Rr = 6, T = 8, B = 18, pw = W - L - Rr, ph = H - T - B;
    const xmax = x[x.length - 1] || 1;
    let ymin = Infinity, ymax = -Infinity;
    // valori mancanti (null o NaN): non contano per la scala e interrompono la linea
    for (const s of series) for (let i = 0; i < s.y.length; i++) { const v = s.y[i]; if (v == null || !isFinite(v)) continue; if (v < ymin) ymin = v; if (v > ymax) ymax = v; }
    if (!isFinite(ymin)) { ymin = 0; ymax = 1; }
    if (symmetric) { const m = Math.max(Math.abs(ymin), Math.abs(ymax), 1); ymin = -m; ymax = m; }
    else { ymin = Math.min(0, ymin); }
    if (ymax - ymin < 1e-6) ymax = ymin + 1;
    const X = v => L + (v / xmax) * pw, Y = v => T + ph - ((v - ymin) / (ymax - ymin)) * ph;
    const muted = css('--muted');
    c.font = '11px system-ui'; c.fillStyle = muted; c.strokeStyle = css('--line'); c.lineWidth = 1;
    const ticks = 4;
    for (let k = 0; k <= ticks; k++) {
      const v = ymin + (k / ticks) * (ymax - ymin), y = Y(v);
      c.beginPath(); c.moveTo(L, y); c.lineTo(W - Rr, y); c.stroke();
      c.textAlign = 'right'; c.fillText((ymax - ymin) < 6 ? v.toFixed(1) : Math.round(v), L - 5, y + 4);
    }
    if (symmetric) { c.strokeStyle = muted; c.beginPath(); c.moveTo(L, Y(0)); c.lineTo(W - Rr, Y(0)); c.stroke(); }
    c.textAlign = 'left'; c.fillText(yLabel || '', L + 4, T + 10);
    c.textAlign = 'right'; c.fillText((xmax / 1000).toFixed(xmax < 10000 ? 1 : 0) + ' km', W - Rr, H - 4);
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
    setCursor(i) { cursor = i; place(); },
    redraw() { size = ''; draw(); },
    destroy() { alive = false; ro.disconnect(); stop(); },
  };
}

// Cerchio G: G laterale (x) e longitudinale (y), punti di tutta la traccia; il punto scelto è un
// pallino sopra la tela.
export function ggChart(box, samples, max = 1.5) {
  const cv = document.createElement('canvas');
  const dot = document.createElement('i'); dot.className = 'cur-dot'; dot.hidden = true;
  box.innerHTML = ''; box.append(cv, dot);
  let cur = null, S = 0, alive = true;
  const place = () => {
    if (!S || !cur) { dot.hidden = true; return; }
    const r = S / 2 - 10;
    dot.hidden = false;
    dot.style.transform = `translate(${(S / 2 + (cur.gx / max) * r).toFixed(1)}px, ${(S / 2 - (cur.gy / max) * r).toFixed(1)}px)`;
  };
  const draw = () => {
    if (!alive) return;
    const w = box.clientWidth;
    if (w < 60 || w === S) return;
    const first = !S;
    S = w;
    cv.style.height = S + 'px';
    const c = fit(cv, S, S);
    const r = S / 2 - 10, cx = S / 2, cy = S / 2;
    c.strokeStyle = css('--line'); c.fillStyle = css('--muted'); c.font = '11px system-ui'; c.textAlign = 'center';
    for (let g = 0.5; g <= max; g += 0.5) { c.beginPath(); c.arc(cx, cy, (g / max) * r, 0, 7); c.stroke(); c.fillText(g.toFixed(1), cx + 12, cy - (g / max) * r + 12); }
    c.beginPath(); c.moveTo(cx - r, cy); c.lineTo(cx + r, cy); c.moveTo(cx, cy - r); c.lineTo(cx, cy + r); c.stroke();
    c.fillText('accelera', cx, 12); c.fillText('frena', cx, S - 3);
    // tutti i punti in un solo tracciato (un rettangolo alla volta costa molto di più)
    c.fillStyle = 'rgba(183,243,74,.35)'; c.beginPath();
    const step = Math.max(1, Math.floor(samples.length / 4000));
    for (let i = 0; i < samples.length; i += step) {
      const p = samples[i];
      c.rect(cx + (p.gx / max) * r - 1, cy - (p.gy / max) * r - 1, 2, 2);
    }
    c.fill();
    place();
    if (first) fadeIn(cv);
  };
  let ready = false;
  const ro = new ResizeObserver(() => { if (ready) draw(); });
  ro.observe(box);
  later(() => { ready = true; draw(); });
  return { set(p) { cur = p; place(); }, destroy() { alive = false; ro.disconnect(); } };
}

// Indicatore di piega per il cruscotto (SVG): arco con la moto inclinata.
export function leanGaugeSVG() {
  return `<svg class="gauge" viewBox="0 0 200 148" aria-hidden="true">
    <path d="M14 104 A86 86 0 0 1 186 104" fill="none" stroke="#222" stroke-width="12" stroke-linecap="round"/>
    <path id="lgL" d="" fill="none" stroke="var(--left)" stroke-width="12" stroke-linecap="round"/>
    <path id="lgR" d="" fill="none" stroke="var(--right)" stroke-width="12" stroke-linecap="round"/>
    <g id="lgBike" class="needle"><line x1="100" y1="104" x2="100" y2="34" stroke="#fff" stroke-width="6" stroke-linecap="round"/><circle cx="100" cy="104" r="7" fill="#fff"/></g>
     <text id="lgTxt" x="100" y="144" text-anchor="middle" fill="#fff" font-family="Barlow Condensed, sans-serif" font-weight="800" font-size="34">0°</text>
  </svg>`;
}
export function setLeanGauge(root, deg) {
  const a = Math.round(Math.max(-65, Math.min(65, deg)) * 4) / 4;
  // stesso angolo (al quarto di grado) del campione prima: niente da ridisegnare
  const svg = root.querySelector('.gauge');
  if (!svg || svg._lean === a) return;
  svg._lean = a;
  const arc = (from, to) => {
    const p = t => { const r = (t - 90) * Math.PI / 180; return [100 + 86 * Math.cos(r), 104 + 86 * Math.sin(r)]; };
    const [x1, y1] = p(from), [x2, y2] = p(to);
    return `M${x1.toFixed(1)} ${y1.toFixed(1)} A86 86 0 0 ${to > from ? 1 : 0} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };
  root.querySelector('#lgL').setAttribute('d', a < -0.5 ? arc(0, a) : '');
  root.querySelector('#lgR').setAttribute('d', a > 0.5 ? arc(0, a) : '');
  // rotazione via CSS: la transizione rende fluido il movimento tra un campione e l'altro
  root.querySelector('#lgBike').style.transform = `rotate(${a.toFixed(1)}deg)`;
  root.querySelector('#lgTxt').textContent = `${Math.round(Math.abs(a))}°`;
}
