// Piccoli strumenti condivisi dalle schermate.
import { $t, LOCALE } from './i18n.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Vai a una pagina. Con replace la nuova prende il posto di quella di adesso: «Indietro» non ripassa da una pagina di passaggio
// (accesso fatto, invito accettato, giro salvato). Il numero della voce lo mette js/app.js.
export const go = (h, { replace = false } = {}) => {
  if (replace && location.hash !== h) history.replaceState({ ...history.state, k: 0 }, '', h);
  else if (location.hash !== h) { location.hash = h; return; }
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};

// Il riquadro degli avvisi c'è dall'inizio, vuoto: un lettore di schermo legge ciò che cambia lì dentro, non ciò che nasce.
let toastT;
export function toastBox() {
  let el = $('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); }
  // in sella sta dentro il cruscotto: ne prende i colori e gira con lui
  const home = $('.dash') || document.body; if (el.parentNode !== home) home.appendChild(el);
  return el;
}
// Il messaggio non copre «Via», né un avviso fermo in basso sul cruscotto: ci sta sopra. Si rimisura quando la pagina è cambiata.
export function toastFit() {
  const el = $('.toast'); if (!el?.textContent) return;
  el.style.bottom = ''; const dash = el.closest('.dash'), low = parseFloat(getComputedStyle(el).bottom) || 0;
  // offset e non rettangoli: il cruscotto può essere girato
  const at = n => { if (dash) return [n.offsetTop, n.offsetTop + n.offsetHeight]; const r = n.getBoundingClientRect(); return [r.top, r.bottom]; }, [top, end] = at(el);
  for (const n of dash ? dash.querySelectorAll('.dalert') : document.querySelectorAll('.gobar .btn')) { const [a, b] = at(n); if (b > a && a < end + 12 && b > top && a > end - top + 60) el.style.bottom = `${low + end - a + 10}px`; }
}
export function toast(msg, ms = 2800) {
  const el = toastBox();
  el.textContent = msg; toastFit();
  el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');  // riparte l'animazione
  clearTimeout(toastT); toastT = setTimeout(() => { el.textContent = ''; }, ms);
}

// Pannello sopra la pagina. Lo chiudono la X in alto, un tocco fuori, Esc e «Indietro»; con modal solo i suoi pulsanti.
// La X c'è da sola, tranne dove il pannello chiede qualcosa e finisce con «Annulla»: lì si toglie da sé.
// Con la tastiera o un lettore di schermo ci si entra, ci si resta dentro e alla fine si torna dove si era.
export function sheet(html, onMount, { modal = false, onClose } = {}) {
  const w = document.createElement('div'), from = document.activeElement;
  w.className = 'sheet';
  w.innerHTML = `<div role="dialog" aria-modal="true" tabindex="-1">${modal ? '' : `<button type="button" class="btn icon ghost sx" data-close aria-label="${$t('Chiudi')}">${I.close}</button>`}<div class="sb">${html}</div></div>`;
  const dlg = w.firstElementChild, box = dlg.lastElementChild;
  const name = () => { const h = box.querySelector('h1, h2, h3, label, p'); if (h) dlg.setAttribute('aria-label', h.textContent.trim().slice(0, 120)); };
  const keys = e => {
    if ($$('.sheet:not(.closing)').pop() !== w) return;                            // ce n'è un altro sopra
    if (e.key === 'Escape') { if (!modal) { e.preventDefault(); close(); } return; }
    if (e.key !== 'Tab') return;
    const F = $$('a[href], button, input, select, textarea, video[controls]', dlg).filter(x => !x.disabled && x.getClientRects().length), at = document.activeElement;
    if (!F.length) e.preventDefault();
    else if (!dlg.contains(at) || at === (e.shiftKey ? F[0] : F[F.length - 1]) || (e.shiftKey && at === dlg)) { e.preventDefault(); F[e.shiftKey ? F.length - 1 : 0].focus(); }
  };
  // «Indietro» del telefono chiude il pannello e non lascia la pagina, dove il browser lo permette (altrove si cambia pagina e il
  // pannello se ne va con lei: closeSheets)
  let watcher = null;
  if (!modal && globalThis.CloseWatcher) try { watcher = new CloseWatcher(); watcher.onclose = () => close(); } catch {}
  // chiusura animata (il pannello scende); senza animazioni si toglie subito
  const close = () => {
    if (w.classList.contains('closing')) return;
    w.classList.add('closing'); document.removeEventListener('keydown', keys); watcher?.destroy(); onClose?.();
    // (sul telefono non si torna in un campo da scrivere: si riaprirebbe la tastiera)
    if (from?.isConnected && w.contains(document.activeElement) && (isComputer() || !from.matches('input, textarea'))) from.focus({ preventScroll: true });
    setTimeout(() => w.remove(), reducedMotion() ? 0 : 200);
  };
  if (!modal) { w.at = location.hash; w.shut = close; }
  w.addEventListener('click', e => { if ((e.target === w && !modal) || e.target.closest('[data-close]')) close(); });
  document.body.appendChild(w); document.addEventListener('keydown', keys);
  // un pannello che ha già il suo «Annulla» non ha bisogno anche della X
  const settle = () => { name(); if (box.querySelector('button[data-close]')) dlg.querySelector('.sx')?.remove(); };
  const ready = onMount && onMount(box, close); settle(); Promise.resolve(ready).then(settle, () => {});
  if (!w.contains(document.activeElement)) dlg.focus({ preventScroll: true });
  return close;
}
// Elenco di scelte: la riga di adesso è segnata, si sceglie con un tocco. items: [{ t, s, on, icon }…]; onPick(voce, chiudi, pulsante)
export const pickSheet = (h, intro, items, onPick, foot = '') => sheet(`<h2>${h}</h2>${intro ? `<p class="muted">${intro}</p>` : ''}<div class="list one">${items.map((o, i) => `<button class="item pk ${o.on ? 'on' : ''}" data-i="${i}" ${o.on ? 'aria-current="true"' : ''}>${o.icon || ''}<div class="grow"><div class="t">${o.t}</div>${o.s ? `<div class="s">${o.s}</div>` : ''}</div></button>`).join('')}</div>${foot}`,
  (el, close) => { el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => onPick(items[+b.dataset.i], close, b)); });
// Cambiata pagina: i pannelli aperti sopra quella di prima se ne vanno con lei
export const closeSheets = () => $$('.sheet').forEach(w => { if (w.shut && w.at !== location.hash) w.shut(); });
// Linguette fra pagine sorelle (Giri, Esplora): collegamenti veri. L: [[chiave, nome, indirizzo]…]
export const segNav = (label, on, L) => `<nav class="seg" aria-label="${label}">${L.map(([k, t, h]) => `<a ${k === on ? 'class="on" aria-current="page"' : ''} href="${h}">${t}</a>`).join('')}</nav>`;
// Una domanda: il titolo è la domanda, sotto che cosa succede. Restituisce true solo se si tocca il pulsante che dice di sì.
export function confirmBox(text, okLabel = $t('Conferma'), danger = false) {
  const [, ask, rest] = String(text).match(/^(.*?\?)\s*(.*)$/s) || ['', text, ''];
  return new Promise(res => {
    sheet(`<h2>${esc(ask)}</h2>${rest ? `<p>${esc(rest)}</p>` : ''}<div class="row end"><button class="btn grow" data-close>${$t('Annulla')}</button><button class="btn grow ${danger ? 'danger' : 'primary'}" id="ok">${esc(okLabel)}</button></div>`,
      (el, close) => { el.querySelector('#ok').onclick = () => { res(true); close(); }; }, { onClose: () => res(false) });
  });
}
// Campo della password, col comando per rileggere quello che si è scritto (in guanti si sbaglia spesso)
export const pwField = (id, label, ac = 'current-password') => `<div class="f grp"><label for="${id}">${label}</label><div class="pwd"><input type="password" id="${id}" autocomplete="${ac}" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" minlength="6" required><button type="button" data-eye="${id}" aria-label="${$t('Mostra la password')}">${$t('Mostra')}</button></div></div>`;
const eye = (b, see) => { $('#' + b.dataset.eye).type = see ? 'text' : 'password'; b.textContent = see ? $t('Nascondi') : $t('Mostra'); b.setAttribute('aria-label', see ? $t('Nascondi la password') : $t('Mostra la password')); };
const page = globalThis.document;               // manca quando i moduli si provano con Node
page?.addEventListener('click', e => { const b = e.target.closest?.('[data-eye]'); if (b) eye(b, $('#' + b.dataset.eye).type === 'password'); });
// il portachiavi del browser propone di salvarla solo se il campo è tornato nascosto
page?.addEventListener('submit', e => $$('[data-eye]', e.target).forEach(b => eye(b, false)), true);
// Una cosa sola da scrivere: il titolo del pannello è il nome del campo
export function promptBox(label, { value = '', type = 'text', ok = $t('Salva'), placeholder = '', note = '' } = {}) {
  const field = type === 'password' ? pwField('pv', $t('Almeno 6 caratteri'), 'new-password') : `<input type="${type}" id="pv" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" aria-label="${esc(label)}">`;
  return new Promise(res => {
    sheet(`<form id="pf"><h2>${esc(label)}</h2>${note ? `<p class="muted">${esc(note)}</p>` : ''}${field}<div class="row end"><button type="button" class="btn grow" data-close>${$t('Annulla')}</button><button class="btn primary grow">${esc(ok)}</button></div></form>`,
      (el, close) => {
        const i = el.querySelector('#pv'); setTimeout(() => i.focus(), 50);
        el.querySelector('#pf').onsubmit = e => { e.preventDefault(); res(i.value.trim()); close(); };
      }, { onClose: () => res(null) });
  });
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Dopo che il browser ha mostrato la pagina: per il lavoro che può aspettare un attimo.
export const afterPaint = fn => requestAnimationFrame(() => setTimeout(fn, 0));

// Pagina ridisegnata con dati appena arrivati: niente animazioni d'entrata (la pagina c'era già).
let quiet = false;
export const setQuiet = v => { quiet = v; };

// I numeri con classe "cu" salgono da zero al loro valore (scritti come si usa nella lingua, stessi decimali). Il separatore delle migliaia può
// essere un punto, una virgola o uno spazio sottile: si guarda qual è quello dei decimali.
const COMMA = new Intl.NumberFormat(LOCALE).format(1.5)[1], NUM = new RegExp(`^(\\d{1,3}(?:[^\\d${COMMA}]\\d{3})+|\\d+)(?:\\${COMMA}(\\d+))?`);
export function countUp(root = document) {
  if (quiet || reducedMotion()) return;
  for (const el of root.querySelectorAll('.cu')) {
    const tn = [...el.childNodes].find(n => n.nodeType === 3 && /\d/.test(n.nodeValue));
    const m = tn && tn.nodeValue.match(NUM); if (!m) continue;
    const dec = m[2] ? m[2].length : 0, target = parseFloat(m[1].replace(/\D/g, '') + '.' + (m[2] || '0'));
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
  try { await navigator.clipboard.writeText(url); toast($t('Link copiato')); return true; } catch {}
  await promptBox($t('Copia il link'), { value: url, ok: $t('Fatto') });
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
  if (!f) NF.set(k, f = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: min, maximumFractionDigits: max }));
  return f;
}
export const fmtKm = m => nf(m < 10000 ? 1 : 0, m < 10000 ? 1 : 0).format(m / 1000);
export const fmtInt = v => nf(0, 0).format(Math.round(v || 0));
// «1 curva», «78 curve»
export const curvesText = n => (Math.round(n) === 1 ? $t`${fmtInt(n)} curva` : $t`${fmtInt(n)} curve`);
export const ridesText = n => (n === 1 ? $t`${n} giro` : $t`${n} giri`);
export const fmt1 = v => nf(1, 1).format(v || 0);
export const fmt2 = v => nf(2, 2).format(v || 0);
// quanti decimali servono, al massimo d: 2 e non 2,0
export const fmtUp = (v, d = 1) => nf(0, d).format(v || 0);
export function fmtDur(s) {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
const DF = {
  day: new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' }),
  dayY: new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }),
  time: new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' }),
};
const dayName = (iso, now, last) => {
  const d = new Date(iso), today = new Date(), y = new Date(today); y.setDate(y.getDate() - 1);
  return d.toDateString() === today.toDateString() ? now : d.toDateString() === y.toDateString() ? last : (d.getFullYear() === today.getFullYear() ? DF.day : DF.dayY).format(d);
};
export const fmtTime = iso => DF.time.format(new Date(iso));
export const fmtDate = (iso, withTime = true) => { const day = dayName(iso, $t('Oggi'), $t('Ieri')); return withTime ? `${day}, ${fmtTime(iso)}` : day; };
// il giorno in mezzo a una frase: «oggi», «ieri», «12 dic»
export const fmtDay = iso => dayName(iso, $t('oggi'), $t('ieri'));
// Posizione live ferma: chi registra la manda ogni 10-15 s. Se tace da più di 45 s l'app è chiusa
// o in secondo piano, lo schermo è spento o manca la rete.
export const STALE_S = 45;
export function staleText(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < STALE_S) return null;
  const t = s < 90 ? Math.round(s / 10) * 10 + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : Math.round(s / 3600) + ' h'; return $t`non invia la posizione da ${t}`;
}

export function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return $t('adesso');
  if (s < 3600) return $t`${Math.floor(s / 60)}\u00a0min\u00a0fa`;
  if (s < 86400) return $t`${Math.floor(s / 3600)}\u00a0h\u00a0fa`;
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
  fwd: P('<path d="M9 18l6-6-6-6"/>'),
  go: P('<path d="M4 12h15M13 6l6 6-6 6"/>'),
  bike: P('<circle cx="5.5" cy="16" r="3.6"/><circle cx="18.5" cy="16" r="3.6"/><path d="M5.5 16l4.5-5.5h5.5L18.5 16M10 10.5L12.5 16h-3M14 7h2.2l1 3"/>'),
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
    return `<rect x="${(x - 2).toFixed(1)}" y="${(H - h).toFixed(1)}" width="4" height="${h.toFixed(1)}" fill="${k === n - 1 ? 'var(--text)' : 'var(--tick)'}"/>${k === best ? `<rect x="${(x - 7).toFixed(1)}" y="${(H - h - 5).toFixed(1)}" width="14" height="3" fill="var(--max)"/>` : ''}`;
  }).join('')}</svg>`;
}

// Firma dell'identità: la scala della piega da 60° a sinistra a 60° a destra, con i due massimi
// (sinistra e destra) segnati in rosso. Il rosso (--max) si usa solo per il massimo raggiunto.
export function leanStrip(l, r, { label = '' } = {}) {
  const W = 240, H = 22, x = a => +((a + 60) / 120 * (W - 4) + 2).toFixed(1);
  const L = Math.min(60, Math.max(0, +l || 0)), Rr = Math.min(60, Math.max(0, +r || 0));
  let s = '';
  for (let a = -60; a <= 60; a += 10) s += `<line x1="${x(a)}" x2="${x(a)}" y1="${a ? (a % 30 ? 10 : 7) : 3}" y2="${H - 5}" stroke="${a ? (a % 30 ? 'var(--tick)' : 'var(--tick2)') : 'var(--text)'}" stroke-width="${a ? 1 : 1.6}" vector-effect="non-scaling-stroke"/>`;
  if (L) s += `<rect x="${x(-L)}" y="11" width="${x(0) - x(-L)}" height="3" fill="var(--left)"/><line x1="${x(-L)}" x2="${x(-L)}" y1="1" y2="${H - 1}" stroke="var(--max)" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
  if (Rr) s += `<rect x="${x(0)}" y="11" width="${x(Rr) - x(0)}" height="3" fill="var(--right)"/><line x1="${x(Rr)}" x2="${x(Rr)}" y1="1" y2="${H - 1}" stroke="var(--max)" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
  return `<svg class="strip" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${s}</svg>`;
}

// Riga in centimetri di quanto ci si sporge, da 10 fuori a 20 dentro la curva: la sinistra sopra la riga, la destra sotto, con la fascia
// del margine. l, r: { cm, err } o null (js/body.js).
export function bodyStrip(l, r) {
  const x = c => +((Math.max(-10, Math.min(20, c)) + 10) * 10).toFixed(1); let s = '<line x1="0" x2="300" y1="17" y2="17" stroke="var(--tick)" vector-effect="non-scaling-stroke"/>';
  for (let c = -10; c <= 20; c++) { const h = c ? (c % 5 ? 3 : 6) : 17; s += `<line x1="${x(c)}" x2="${x(c)}" y1="${17 - h}" y2="${17 + h}" stroke="${c ? (c % 5 ? 'var(--tick)' : 'var(--tick2)') : 'var(--text)'}" stroke-width="${c ? 1 : 1.6}" vector-effect="non-scaling-stroke"/>`; }
  for (const [q, y, col] of [[l, 3, 'var(--left)'], [r, 21, 'var(--right)']]) if (q) s += `<rect x="${x(q.cm - q.err)}" y="${y + 3}" width="${(x(q.cm + q.err) - x(q.cm - q.err)).toFixed(1)}" height="4" fill="${col}" opacity=".28"/><rect x="${(x(q.cm) - 1.6).toFixed(1)}" y="${y}" width="3.2" height="10" fill="${col}"/>`;
  return `<svg class="cmstrip" viewBox="0 0 300 34" preserveAspectRatio="none" aria-hidden="true">${s}</svg>`;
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

// Riga «nome, valore di adesso»: un tocco apre il suo pannello. Con v booleano è un interruttore, con href porta a un'altra pagina.
const rowName = (n, note) => `<span class="n">${n}${note ? `<small>${note}</small>` : ''}</span>`;
export const setRow = (k, n, v, { note = '', cls = '' } = {}) => (typeof v === 'boolean'
  ? `<label class="setr">${rowName(n, note)}<input type="checkbox" role="switch" class="sw" data-sw="${k}" ${v ? 'checked' : ''}></label>`
  : `<button type="button" class="setr ${cls}" data-k="${k}">${rowName(n, note)}<span class="v">${v}</span>${I.next}</button>`);
export const linkRow = (href, n, v = '', { note = '' } = {}) => `<a class="setr" href="${href}">${rowName(n, note)}<span class="v">${v}</span>${I.next}</a>`;

// Niente da mostrare: che cosa ci sarà, e il comando per riempirlo. Attesa: le tacche che corrono, con che cosa si aspetta.
export const emptyBox = (text, action = '') => `<div class="empty"><p>${text}</p>${action}</div>`;
export const waitBox = text => `<p class="wait" role="status">${text}</p>`;
