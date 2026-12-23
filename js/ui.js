// Piccoli strumenti condivisi dalle schermate.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const go = h => { if (location.hash !== h) location.hash = h; else window.dispatchEvent(new HashChangeEvent('hashchange')); };

// Il riquadro degli avvisi c'è dall'inizio, vuoto: un lettore di schermo legge ciò che cambia lì dentro, non ciò che nasce.
let toastT;
export function toastBox() {
  let el = $('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  return el;
}
export function toast(msg, ms = 2800) {
  const el = toastBox();
  el.textContent = msg;
  el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');  // riparte l'animazione
  clearTimeout(toastT); toastT = setTimeout(() => { el.textContent = ''; }, ms);
}

// Pannello sopra la pagina. Lo chiudono i comandi con data-close, un tocco fuori ed Esc; con modal solo i suoi pulsanti.
// Con la tastiera o un lettore di schermo ci si entra, ci si resta dentro e alla fine si torna dove si era.
export function sheet(html, onMount, { modal = false, onClose } = {}) {
  const w = document.createElement('div'), from = document.activeElement;
  w.className = 'sheet';
  w.innerHTML = `<div role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  const box = w.firstElementChild;
  const name = () => { const h = box.querySelector('h1, h2, h3, label, p'); if (h) box.setAttribute('aria-label', h.textContent.trim().slice(0, 120)); };
  const keys = e => {
    if ($$('.sheet:not(.closing)').pop() !== w) return;                            // ce n'è un altro sopra
    if (e.key === 'Escape') { if (!modal) { e.preventDefault(); w.click(); } return; }
    if (e.key !== 'Tab') return;
    const F = $$('a[href], button, input, select, textarea, video[controls]', box).filter(x => !x.disabled && x.getClientRects().length), at = document.activeElement;
    if (!F.length) e.preventDefault();
    else if (!box.contains(at) || at === (e.shiftKey ? F[0] : F[F.length - 1]) || (e.shiftKey && at === box)) { e.preventDefault(); F[e.shiftKey ? F.length - 1 : 0].focus(); }
  };
  // chiusura animata (il pannello scende); senza animazioni si toglie subito
  const close = () => {
    if (w.classList.contains('closing')) return;
    w.classList.add('closing'); document.removeEventListener('keydown', keys); onClose?.();
    // (sul telefono non si torna in un campo da scrivere: si riaprirebbe la tastiera)
    if (from?.isConnected && w.contains(document.activeElement) && (isComputer() || !from.matches('input, textarea'))) from.focus({ preventScroll: true });
    setTimeout(() => w.remove(), reducedMotion() ? 0 : 200);
  };
  w.addEventListener('click', e => { if ((e.target === w && !modal) || e.target.closest('[data-close]')) close(); });
  document.body.appendChild(w); document.addEventListener('keydown', keys);
  const ready = onMount && onMount(box, close); name(); Promise.resolve(ready).then(name, () => {});
  if (!w.contains(document.activeElement)) box.focus({ preventScroll: true });
  return close;
}
// Linguette fra pagine sorelle (Giri, Esplora): collegamenti veri. L: [[chiave, nome, indirizzo]…]
export const segNav = (label, on, L) => `<nav class="seg" aria-label="${label}">${L.map(([k, t, h]) => `<a ${k === on ? 'class="on" aria-current="page"' : ''} href="${h}">${t}</a>`).join('')}</nav>`;
export function confirmBox(text, okLabel = 'Conferma', danger = false) {
  return new Promise(res => {
    sheet(`<p style="font-size:17px">${esc(text)}</p><div class="row" style="margin-top:16px"><button class="btn grow" data-close>Annulla</button><button class="btn grow ${danger ? 'danger' : 'primary'}" id="ok">${esc(okLabel)}</button></div>`,
      (el, close) => {
        el.closest('.sheet').addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === el.parentElement) res(false); });
        el.querySelector('#ok').onclick = () => { close(); res(true); };
      });
  });
}
// Campo della password, col comando per rileggere quello che si è scritto (in guanti si sbaglia spesso)
export const pwField = (id, label, ac = 'current-password') => `<div class="f grp"><label for="${id}">${label}</label><div class="pwd"><input type="password" id="${id}" autocomplete="${ac}" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" minlength="6" required><button type="button" data-eye="${id}" aria-label="Mostra la password">Mostra</button></div></div>`;
const eye = (b, see) => { $('#' + b.dataset.eye).type = see ? 'text' : 'password'; b.textContent = see ? 'Nascondi' : 'Mostra'; b.setAttribute('aria-label', b.textContent + ' la password'); };
const page = globalThis.document;               // manca quando i moduli si provano con Node
page?.addEventListener('click', e => { const b = e.target.closest?.('[data-eye]'); if (b) eye(b, b.textContent === 'Mostra'); });
// il portachiavi del browser propone di salvarla solo se il campo è tornato nascosto
page?.addEventListener('submit', e => $$('[data-eye]', e.target).forEach(b => eye(b, false)), true);
export function promptBox(label, { value = '', type = 'text', ok = 'Salva', placeholder = '' } = {}) {
  return new Promise(res => {
    sheet(`<form id="pf" class="stack">${type === 'password' ? pwField('pv', esc(label), 'new-password') : `<label class="f">${esc(label)}<input type="${type}" id="pv" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off"></label>`}<div class="row"><button type="button" class="btn grow" data-close>Annulla</button><button class="btn primary grow">${esc(ok)}</button></div></form>`,
      (el, close) => {
        const i = el.querySelector('#pv'); setTimeout(() => i.focus(), 50);
        el.closest('.sheet').addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === el.parentElement) res(null); });
        el.querySelector('#pf').onsubmit = e => { e.preventDefault(); close(); res(i.value.trim()); };
      });
  });
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Dopo che il browser ha mostrato la pagina: per il lavoro che può aspettare un attimo.
export const afterPaint = fn => requestAnimationFrame(() => setTimeout(fn, 0));

// Pagina ridisegnata con dati appena arrivati: niente animazioni d'entrata (la pagina c'era già).
let quiet = false;
export const setQuiet = v => { quiet = v; };

// I numeri con classe "cu" salgono da zero al loro valore (formato italiano, stessi decimali).
export function countUp(root = document) {
  if (quiet || reducedMotion()) return;
  for (const el of root.querySelectorAll('.cu')) {
    const tn = [...el.childNodes].find(n => n.nodeType === 3 && /\d/.test(n.nodeValue));
    const m = tn && tn.nodeValue.match(/^(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d+))?/);
    if (!m) continue;
    const dec = m[2] ? m[2].length : 0, target = parseFloat(m[1].replace(/\./g, '') + '.' + (m[2] || '0'));
    if (!(target > 0)) continue;
    const rest = tn.nodeValue.slice(m[0].length), t0 = performance.now(), D = 600;
    const fmt = v => nf(dec, dec).format(v);
    const step = now => {
      const k = Math.min(1, (now - t0) / D), e = 1 - (1 - k) ** 3;
      tn.nodeValue = fmt(k < 1 ? target * e : target) + rest;
      if (k < 1) requestAnimationFrame(step);
    };
    tn.nodeValue = fmt(0) + rest;
    requestAnimationFrame(step);
  }
}

export async function share({ title, text, url }) {
  if (navigator.share) { try { await navigator.share({ title, text, url }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
  try { await navigator.clipboard.writeText(url); toast('Link copiato'); return true; } catch {}
  await promptBox('Copia il link', { value: url, ok: 'Fatto' });
  return true;
}

// File da salvare o mandare (foglio di condivisione dove c'è, altrimenti scaricamento)
export async function shareFile(blob, name) {
  const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 20000);
  return true;
}

// formati (i formattatori si creano una volta: toLocaleString con opzioni ne crea uno a ogni
// chiamata, e negli elenchi e nel cruscotto le chiamate sono tante)
const NF = new Map();
function nf(min, max) {
  const k = min + ':' + max;
  let f = NF.get(k);
  if (!f) NF.set(k, f = new Intl.NumberFormat('it-IT', { minimumFractionDigits: min, maximumFractionDigits: max }));
  return f;
}
export const fmtKm = m => nf(m < 10000 ? 1 : 0, m < 10000 ? 1 : 0).format(m / 1000);
export const fmtInt = v => nf(0, 0).format(Math.round(v || 0));
export const fmt1 = v => nf(1, 1).format(v || 0);
export const fmt2 = v => nf(2, 2).format(v || 0);
export function fmtDur(s) {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
const DF = {
  day: new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }),
  dayY: new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }),
  time: new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }),
};
export function fmtDate(iso, withTime = true) {
  const d = new Date(iso), today = new Date();
  const same = d.toDateString() === today.toDateString();
  const y = new Date(today); y.setDate(y.getDate() - 1);
  const day = same ? 'Oggi' : d.toDateString() === y.toDateString() ? 'Ieri'
    : (d.getFullYear() === today.getFullYear() ? DF.day : DF.dayY).format(d);
  return withTime ? `${day}, ${DF.time.format(d)}` : day;
}
// Posizione live ferma: chi registra la manda ogni 10-15 s. Se tace da più di 45 s l'app è chiusa
// o in secondo piano, lo schermo è spento o manca la rete.
export const STALE_S = 45;
export function staleText(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < STALE_S) return null;
  return `non invia la posizione da ${s < 90 ? Math.round(s / 10) * 10 + ' s' : Math.round(s / 60) + ' min'}`;
}

export function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'adesso';
  if (s < 3600) return `${Math.floor(s / 60)} min fa`;
  if (s < 86400) return `${Math.floor(s / 3600)} h fa`;
  return fmtDate(iso, false);
}

const P = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const I = {
  home: P('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  rides: P('<path d="M4 19c4 0 4-6 8-6s4 6 8 6"/><circle cx="6" cy="7" r="2"/><path d="M6 9v4"/>'),
  explore: P('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  group: P('<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.8.3 5 2.6 5 5.8"/>'),
  bell: P('<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21a2 2 0 0 0 4 0"/>'),
  gear: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  back: P('<path d="M15 18l-6-6 6-6"/>'),
  share: P('<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/>'),
  play: P('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'),
  pause: P('<path d="M7 4h3v16H7zM14 4h3v16h-3z" fill="currentColor"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  pin: P('<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>'),
  more: P('<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>'),
  target: P('<circle cx="12" cy="12" r="6"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  mic: P('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  micoff: P('<path d="M9 9V6a3 3 0 0 1 6 0v5M15 14a3 3 0 0 1-6-1M5 11a7 7 0 0 0 11 5.7M19 11a7 7 0 0 1-.6 2.8M12 18v3M4 4l16 16"/>'),
  close: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  next: '<svg class="nx" viewBox="0 0 12 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3l7 7-7 7"/></svg>',
  swap: P('<path d="M7 4v14M3 14l4 4 4-4M17 20V6M13 10l4-4 4 4"/>'),
  trash: P('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
};
// Segno di Piega: scala graduata, ago e tacca rossa del massimo (generato da scripts/icone.mjs)
export const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#17181c" stroke="#2a2c32"/><line x1="12.95" y1="33" x2="19.01" y2="36.5" stroke="#eceef1" stroke-width="2.4"/><line x1="15.15" y1="29.86" x2="18.21" y2="32.43" stroke="#8d9099" stroke-width="1.6"/><line x1="17.86" y1="27.15" x2="20.43" y2="30.21" stroke="#8d9099" stroke-width="1.6"/><line x1="21" y1="24.95" x2="24.5" y2="31.01" stroke="#eceef1" stroke-width="2.4"/><line x1="24.48" y1="23.33" x2="25.84" y2="27.09" stroke="#8d9099" stroke-width="1.6"/><line x1="28.18" y1="22.33" x2="28.87" y2="26.27" stroke="#8d9099" stroke-width="1.6"/><line x1="32" y1="22" x2="32" y2="29" stroke="#eceef1" stroke-width="2.4"/><line x1="35.82" y1="22.33" x2="35.13" y2="26.27" stroke="#8d9099" stroke-width="1.6"/><line x1="39.52" y1="23.33" x2="38.16" y2="27.09" stroke="#8d9099" stroke-width="1.6"/><line x1="43" y1="24.95" x2="39.5" y2="31.01" stroke="#eceef1" stroke-width="2.4"/><line x1="46.14" y1="27.15" x2="43.57" y2="30.21" stroke="#8d9099" stroke-width="1.6"/><line x1="48.85" y1="29.86" x2="45.79" y2="32.43" stroke="#8d9099" stroke-width="1.6"/><line x1="51.05" y1="33" x2="44.99" y2="36.5" stroke="#eceef1" stroke-width="2.4"/><line x1="14.81" y1="27.97" x2="9.69" y2="23.2" stroke="#ff2a3d" stroke-width="3.6"/><line x1="32" y1="44" x2="19.07" y2="27.45" stroke="#eceef1" stroke-width="3.8"/><circle cx="32" cy="44" r="3.6" fill="#eceef1"/></svg>`;

// Andamento dei massimi di piega degli ultimi giri (dal più vecchio al più recente): una tacca per
// giro, l'ultimo in nero, il migliore con la tacca rossa del massimo. Scala dal minimo al massimo
// dei valori, così si vede anche il grado in più.
export function leanTrend(vals) {
  const W = 270, H = 56, n = vals.length, lo = Math.min(...vals) - 3, hi = Math.max(...vals), best = vals.lastIndexOf(hi);
  const step = W / Math.max(n, 10);
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${vals.map((v, k) => {
    const h = 6 + (v - lo) / Math.max(1, hi - lo) * (H - 12), x = (k + 0.5) * step;
    return `<rect x="${(x - 2).toFixed(1)}" y="${(H - h).toFixed(1)}" width="4" height="${h.toFixed(1)}" fill="${k === n - 1 ? 'var(--text)' : '#b9b9b3'}"/>${k === best ? `<rect x="${(x - 7).toFixed(1)}" y="${(H - h - 5).toFixed(1)}" width="14" height="3" fill="var(--max)"/>` : ''}`;
  }).join('')}</svg>`;
}

// Firma dell'identità: la scala della piega da 60° a sinistra a 60° a destra, con i due massimi
// (sinistra e destra) segnati in rosso. Il rosso (--max) si usa solo per il massimo raggiunto.
export function leanStrip(l, r, { label = '' } = {}) {
  const W = 240, H = 22, x = a => +((a + 60) / 120 * (W - 4) + 2).toFixed(1);
  const L = Math.min(60, Math.max(0, +l || 0)), Rr = Math.min(60, Math.max(0, +r || 0));
  let s = '';
  for (let a = -60; a <= 60; a += 10) s += `<line x1="${x(a)}" x2="${x(a)}" y1="${a ? (a % 30 ? 10 : 7) : 3}" y2="${H - 5}" stroke="${a ? (a % 30 ? '#c4c4be' : '#8f9196') : 'var(--text)'}" stroke-width="${a ? 1 : 1.6}" vector-effect="non-scaling-stroke"/>`;
  if (L) s += `<rect x="${x(-L)}" y="11" width="${x(0) - x(-L)}" height="3" fill="var(--left)"/><line x1="${x(-L)}" x2="${x(-L)}" y1="1" y2="${H - 1}" stroke="var(--max)" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
  if (Rr) s += `<rect x="${x(0)}" y="11" width="${x(Rr) - x(0)}" height="3" fill="var(--right)"/><line x1="${x(Rr)}" x2="${x(Rr)}" y1="1" y2="${H - 1}" stroke="var(--max)" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
  return `<svg class="strip" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${s}</svg>`;
}

// Forma di una strada o di un giro in piccolo: nord in alto, proporzioni vere (come la vedrebbe un drone).
export function shape(line, { color = 'var(--text)', size = 56, w = 2.4 } = {}) {
  if (!line?.length) return `<svg class="shape" viewBox="0 0 ${size} ${size}" aria-hidden="true"></svg>`;
  const k = Math.cos(line[0][0] * Math.PI / 180), step = Math.max(1, Math.floor(line.length / 140)), P = line.filter((_, i) => i % step === 0 || i === line.length - 1).map(p => [p[1] * k, -p[0]]);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const m = 4, s = (size - 2 * m) / Math.max(x1 - x0, y1 - y0, 1e-9), ox = (size - (x1 - x0) * s) / 2, oy = (size - (y1 - y0) * s) / 2;
  return `<svg class="shape" viewBox="0 0 ${size} ${size}" aria-hidden="true"><path d="M${P.map(([x, y]) => `${((x - x0) * s + ox).toFixed(1)} ${((y - y0) * s + oy).toFixed(1)}`).join('L')}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

// Computer: nessun puntatore "a dito" e nessun punto di tocco. Si guardano le capacità dello
// schermo, non il nome del dispositivo; un portatile touch conta come tablet.
export const isComputer = () => !window.matchMedia('(any-pointer: coarse)').matches && !(navigator.maxTouchPoints > 0);

// Aperta dalla schermata Home, senza le barre del browser
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// Il browser aggiunge le app alla Home dal menu Condividi (chi lo fa espone questa proprietà)
export const addFromShare = 'standalone' in navigator;
// Installazione proposta dal browser, dove c'è: si tiene da parte e si offre con un nostro pulsante
export const installer = {
  ev: null, get ready() { return !!this.ev; },
  async ask() { const e = this.ev; this.ev = null; if (!e) return false; e.prompt(); return (await e.userChoice).outcome === 'accepted'; },
};
globalThis.addEventListener?.('beforeinstallprompt', e => { e.preventDefault(); installer.ev = e; });

// Riga «nome, valore di adesso»: un tocco apre il suo pannello. Con v booleano è un interruttore.
export const setRow = (k, n, v, { note = '', cls = '' } = {}) => (typeof v === 'boolean'
  ? `<label class="setr"><span class="n">${n}${note ? `<small>${note}</small>` : ''}</span><input type="checkbox" role="switch" class="sw" data-sw="${k}" ${v ? 'checked' : ''}></label>`
  : `<button type="button" class="setr ${cls}" data-k="${k}"><span class="n">${n}${note ? `<small>${note}</small>` : ''}</span><span class="v">${v}</span></button>`);
