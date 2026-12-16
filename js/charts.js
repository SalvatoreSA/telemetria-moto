// Grafici su canvas: velocità, piega e G lungo la distanza, con cursore condiviso.
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

export function lineChart(box, { x, series, onCursor, yLabel, symmetric }) {
  const cv = document.createElement('canvas');
  box.innerHTML = ''; box.appendChild(cv);
  let cursor = null;
  const draw = () => {
    cv._X = cv._X || { L: 34, pw: 1, xmax: 1 };
    const dpr = window.devicePixelRatio || 1, W = box.clientWidth, H = box.clientHeight;
    if (W < 60 || H < 40) return;
    cv.width = W * dpr; cv.height = H * dpr;
    const c = cv.getContext('2d'); c.scale(dpr, dpr); c.clearRect(0, 0, W, H);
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
    c.font = '11px system-ui'; c.fillStyle = css('--muted'); c.strokeStyle = css('--line'); c.lineWidth = 1;
    const ticks = 4;
    for (let k = 0; k <= ticks; k++) {
      const v = ymin + (k / ticks) * (ymax - ymin), y = Y(v);
      c.beginPath(); c.moveTo(L, y); c.lineTo(W - Rr, y); c.stroke();
      c.textAlign = 'right'; c.fillText((ymax - ymin) < 6 ? v.toFixed(1) : Math.round(v), L - 5, y + 4);
    }
    if (symmetric) { c.strokeStyle = css('--muted'); c.beginPath(); c.moveTo(L, Y(0)); c.lineTo(W - Rr, Y(0)); c.stroke(); }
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
    if (cursor != null) {
      const px = X(x[cursor]);
      c.strokeStyle = css('--text'); c.lineWidth = 1; c.beginPath(); c.moveTo(px, T); c.lineTo(px, T + ph); c.stroke();
    }
    cv._X = { L, pw, xmax };
  };
  const pick = ev => {
    const r = cv.getBoundingClientRect(), p = ev.touches ? ev.touches[0] : ev;
    const { L, pw, xmax } = cv._X;
    const xv = Math.max(0, Math.min(1, (p.clientX - r.left - L) / pw)) * xmax;
    let lo = 0, hi = x.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (x[m] < xv) lo = m + 1; else hi = m; }
    onCursor && onCursor(lo);
  };
  let dragging = false;
  const up = () => { dragging = false; };
  cv.addEventListener('pointerdown', e => { dragging = true; pick(e); });
  cv.addEventListener('pointermove', e => { if (dragging || e.pointerType === 'mouse') pick(e); });
  window.addEventListener('pointerup', up);
  cv.addEventListener('touchmove', e => { pick(e); }, { passive: true });
  const ro = new ResizeObserver(draw); ro.observe(box);
  draw();
  return { setCursor(i) { cursor = i; draw(); }, redraw: draw, destroy() { ro.disconnect(); window.removeEventListener('pointerup', up); } };
}

// Cerchio G: G laterale (x) e longitudinale (y), punti di tutta la traccia.
export function ggChart(box, samples, max = 1.5) {
  const cv = document.createElement('canvas'); box.innerHTML = ''; box.appendChild(cv);
  let cur = null;
  const draw = () => {
    const dpr = window.devicePixelRatio || 1, S = box.clientWidth;
    if (S < 60) return;
    cv.width = S * dpr; cv.height = S * dpr; cv.style.height = S + 'px';
    const c = cv.getContext('2d'); c.scale(dpr, dpr);
    const r = S / 2 - 10, cx = S / 2, cy = S / 2;
    c.strokeStyle = css('--line'); c.fillStyle = css('--muted'); c.font = '11px system-ui'; c.textAlign = 'center';
    for (let g = 0.5; g <= max; g += 0.5) { c.beginPath(); c.arc(cx, cy, (g / max) * r, 0, 7); c.stroke(); c.fillText(g.toFixed(1), cx + 12, cy - (g / max) * r + 12); }
    c.beginPath(); c.moveTo(cx - r, cy); c.lineTo(cx + r, cy); c.moveTo(cx, cy - r); c.lineTo(cx, cy + r); c.stroke();
    c.fillText('accelera', cx, 12); c.fillText('frena', cx, S - 3);
    c.fillStyle = 'rgba(183,243,74,.35)';
    const step = Math.max(1, Math.floor(samples.length / 4000));
    for (let i = 0; i < samples.length; i += step) {
      const p = samples[i];
      c.fillRect(cx + (p.gx / max) * r - 1, cy - (p.gy / max) * r - 1, 2, 2);
    }
    if (cur) { c.fillStyle = '#fff'; c.beginPath(); c.arc(cx + (cur.gx / max) * r, cy - (cur.gy / max) * r, 5, 0, 7); c.fill(); }
  };
  const ro = new ResizeObserver(draw); ro.observe(box); draw();
  return { set(p) { cur = p; draw(); }, destroy() { ro.disconnect(); } };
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
  const a = Math.max(-65, Math.min(65, deg));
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
