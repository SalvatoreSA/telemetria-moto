// Piccoli strumenti condivisi dalle schermate.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const go = h => { if (location.hash !== h) location.hash = h; else window.dispatchEvent(new HashChangeEvent('hashchange')); };

let toastT;
export function toast(msg, ms = 2800) {
  let el = $('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false;
  el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');  // riparte l'animazione
  clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, ms);
}

// modal: un tocco fuori dal pannello non lo chiude (si chiude solo con i suoi pulsanti).
export function sheet(html, onMount, { modal = false } = {}) {
  const w = document.createElement('div');
  w.className = 'sheet';
  w.innerHTML = `<div role="dialog" aria-modal="true">${html}</div>`;
  // chiusura animata (il pannello scende); senza animazioni si toglie subito
  const close = () => {
    if (w.classList.contains('closing')) return;
    w.classList.add('closing');
    setTimeout(() => w.remove(), reducedMotion() ? 0 : 200);
  };
  w.addEventListener('click', e => { if ((e.target === w && !modal) || e.target.closest('[data-close]')) close(); });
  document.body.appendChild(w);
  onMount && onMount(w.firstElementChild, close);
  return close;
}
export function confirmBox(text, okLabel = 'Conferma', danger = false) {
  return new Promise(res => {
    sheet(`<p style="font-size:17px">${esc(text)}</p><div class="row" style="margin-top:16px"><button class="btn grow" data-close>Annulla</button><button class="btn grow ${danger ? 'danger' : 'primary'}" id="ok">${esc(okLabel)}</button></div>`,
      (el, close) => {
        el.closest('.sheet').addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === el.parentElement) res(false); });
        el.querySelector('#ok').onclick = () => { close(); res(true); };
      });
  });
}
export function promptBox(label, { value = '', type = 'text', ok = 'Salva', placeholder = '' } = {}) {
  return new Promise(res => {
    sheet(`<form id="pf" class="stack"><label class="f">${esc(label)}<input type="${type}" id="pv" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off"></label><div class="row"><button type="button" class="btn grow" data-close>Annulla</button><button class="btn primary grow">${esc(ok)}</button></div></form>`,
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
  trash: P('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
};
export const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#ff5a1f"/><path d="M14 46 A22 22 0 0 1 50 22" fill="none" stroke="#1a0a03" stroke-width="6" stroke-linecap="round"/><path d="M32 46 L44 18" stroke="#fff" stroke-width="6" stroke-linecap="round"/><circle cx="32" cy="46" r="5" fill="#fff"/></svg>`;

// Computer: nessun puntatore "a dito" e nessun punto di tocco. Si guardano le capacità dello
// schermo, non il nome del dispositivo; un portatile touch conta come tablet.
export const isComputer = () => !window.matchMedia('(any-pointer: coarse)').matches && !(navigator.maxTouchPoints > 0);
