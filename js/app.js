// Piega: avvio, navigazione e schermate comuni.
import * as api from './api.js';
import { sb, me } from './api.js';
import { $, esc, go, toast, toastBox, toastFit, I, LOGO, ago, setQuiet, isStandalone, closeSheets, reducedMotion } from './ui.js';
import { idb } from './idb.js';
import { viewStart } from './views/start.js';
import { checkInterrupted, dashNotice } from './views/record.js';
import { viewRides } from './views/rides.js';
import { viewRide, viewShared } from './views/ride.js';
import { viewExplore } from './views/explore.js';
import { viewRoad } from './views/road.js';
import { viewGroups, viewGroup, viewJoin, viewSession } from './views/groups.js';
import { viewHome } from './views/home.js';
import { viewSettings } from './views/settings.js';
import { viewAuth, viewNotifications, viewAlert, viewFollow } from './views/misc.js';
import { viewAdmin } from './views/admin.js';
import { viewGarage } from './views/garage.js';
import { viewCoach } from './views/coach.js';
import { $t, LANG } from './i18n.js';

const app = $('#app');
// app aggiunta alla Home (niente barre del browser): alcuni ritocchi di stile
document.documentElement.classList.toggle('standalone', isStandalone());
// barra di caricamento in alto, solo se la pagina ci mette più di un attimo
const loadbar = document.createElement('div');
loadbar.className = 'loadbar'; loadbar.setAttribute('aria-hidden', 'true');
document.body.appendChild(loadbar);
toastBox();
let loadT = null;
const loading = on => { clearTimeout(loadT); if (on) loadT = setTimeout(() => loadbar.classList.add('on'), 150); else loadbar.classList.remove('on'); };
let cleanup = null;
let unread = 0;
// su iPhone lo stato :active (il pulsante che si abbassa al tocco) c'è solo con un ascoltatore touch
document.addEventListener('touchstart', () => {}, { passive: true });

const ROUTES = [
  [/^#\/?$/, viewHome, 'home'],
  [/^#\/accedi$/, viewAuth, null, true],
  [/^#\/registra(?:\/([\w-]+))?$/, viewStart, null],
  [/^#\/giri(?:\/(mappa|riepilogo)(?:\/(\d{4}(?:-\d{2})?))?)?$/, viewRides, 'rides'],
  [/^#\/giro\/([\w-]+)$/, viewRide, 'rides'],
  [/^#\/s\/([\w-]+)$/, viewShared, null, true],
  [/^#\/esplora(?:\/(anello|giri))?$/, viewExplore, 'explore'],
  [/^#\/strada\/(\w+)$/, viewRoad, 'explore', true],
  [/^#\/gruppi$/, viewGroups, 'groups'],
  [/^#\/gruppo\/([\w-]+)$/, viewGroup, 'groups'],
  [/^#\/entra\/([\w-]+)$/, viewJoin, 'groups'],
  [/^#\/uscita\/([\w-]+)$/, viewSession, 'groups'],
  [/^#\/notifiche$/, viewNotifications, 'bell'],
  [/^#\/impostazioni(?:\/(codice))?$/, viewSettings, 'settings'],
  [/^#\/allarme\/([\w-]+)$/, viewAlert, 'bell'],
  [/^#\/segui\/([\w-]+)$/, viewFollow, null, true],
  [/^#\/admin$/, viewAdmin, 'settings'],
  [/^#\/garage$/, viewGarage, 'garage'],
  [/^#\/coach$/, viewCoach, 'coach'],
];

// Barra in basso: una sola, fuori dalle pagine. Non si ricrea a ogni pagina e la scheda toccata si
// accende subito, prima che arrivino i dati. Le pagine la chiedono con nav(scheda) nel loro HTML.
// Resta la stessa per tutta la visita: un gestore messo per sbaglio da una pagina (con un selettore troppo largo) non se ne va
// più. Perciò la sua etichetta (data-bar) non la usa nessun altro: lo controlla scripts/controlla.mjs.
const navEl = document.createElement('nav');
navEl.className = 'nav'; navEl.hidden = true; navEl.setAttribute('aria-label', $t('Pagine'));
document.body.appendChild(navEl);
let navWant = null;
// pagine che sulla barra del telefono non ci sono: si accende quella da cui ci si arriva
const UNDER = { garage: 'home', settings: 'home', coach: 'home' };
function showNav(active) {
  document.documentElement.classList.toggle('has-nav', active != null);
  if (active == null) { navEl.hidden = true; return; }
  if (!navEl.firstChild) {
    const a = (h, k, icon, label, cls = '') => `<a href="${h}" ${cls && `class="${cls}"`} data-bar="${k}">${icon}<span>${label}</span></a>`;
    navEl.innerHTML = `<a href="#/" class="nside nbrand" aria-label="Piega">${LOGO}<b>Piega</b></a>` + a('#/', 'home', I.home, $t('Home')) + a('#/giri', 'rides', I.rides, $t('Giri')) + a('#/esplora', 'explore', I.explore, $t('Esplora')) + a('#/gruppi', 'groups', I.group, $t('Gruppi')) + a('#/coach', 'coach', I.target, $t('Coach'), 'nside') + a('#/garage', 'garage', I.bike, $t('Garage'), 'nside') + a('#/notifiche', 'bell', I.bell, $t('Avvisi'))
      + a('#/impostazioni', 'settings', I.gear, $t('Impostazioni'), 'nside nset');
    setUnread(unread);
  }
  navEl.hidden = false;
  for (const el of navEl.children) {
    const on = el.dataset.bar === active;
    el.classList.toggle('under', el.dataset.bar === UNDER[active]);
    if (el.classList.contains('on') === on) continue;
    el.classList.toggle('on', on);
    if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
  }
}
// La scheda accesa, toccata di nuovo, riporta in cima. Da una pagina interna riporta al suo elenco, dov'era (enter, sotto).
let again = null;
navEl.addEventListener('click', e => {
  const a = e.target.closest('a[data-bar]'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const h = a.getAttribute('href');
  if (h === (location.hash || '#/')) { e.preventDefault(); placed?.(); app.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); }
  else again = a.matches('.on, .under') ? h : null;
});
export function nav(active) { navWant = active; showNav(active); return ''; }
// Testata di ogni pagina: indietro (back: dove si va se dietro non c'è niente), titolo, comandi a destra (acts). Con le linguette
// fra pagine sorelle (tabs) la riga nera è una sola, sotto di loro.
export function topbar(title, back, { acts = '', tabs = '', id = '', detail = !!back } = {}) {
  return `<header class="top${tabs ? ' tabbed' : ''}${detail ? ' detail' : ''}">${back ? `<a class="btn icon ghost back" data-back href="${back}" aria-label="${$t('Indietro')}">${I.back}</a>` : ''}<h1${id ? ` id="${id}"` : ''}>${esc(title)}</h1>${acts}</header>${tabs}`;
}
export function setUnread(n) {
  unread = n;
  const b = document.querySelector('.nav a[href="#/notifiche"]');
  if (!b) return;
  let el = b.querySelector('.badge');
  if (!n) { el && el.remove(); return; }
  if (!el) { el = document.createElement('i'); el.className = 'badge'; b.appendChild(el); }
  el.textContent = n > 9 ? '9+' : n;
}

// ------------------------------------------------------------------ avanti, indietro, e il punto in cui si era
// Ogni voce della cronologia ha un numero (history.state.k) e sa quante pagine dell'app ha dietro (d). Tornando a una pagina già
// vista la si ritrova dov'era: posizione di lettura e le poche cose che le viste ricordano (remember, recall). Vale anche dopo una
// ricarica. Una pagina nuova parte dall'alto, ma solo quando è pronta: quella di prima non salta sotto gli occhi mentre si aspetta.
const SPOTS = 'piega_posti';
const spots = new Map((() => { try { return JSON.parse(sessionStorage.getItem(SPOTS)) || []; } catch { return []; } })());
let cur = null, shownK = 0, lastK = 0;             // cur: la voce di adesso { k, d }; shownK: quella che si vede davvero
// «dov'ero»: si segna lasciando la pagina e quando l'app va in secondo piano (potrebbe non tornare)
function mark() { const s = cur && shownK === cur.k && spots.get(cur.k); if (s) s.y = Math.round(app.scrollTop); }
const keepSpots = () => { mark(); try { sessionStorage.setItem(SPOTS, JSON.stringify([...spots].slice(-60))); } catch {} };
addEventListener('pagehide', keepSpots); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keepSpots(); });
// entra nella voce mostrata dal browser: { y: dove mettersi, back: già vista, same: è quella che si sta guardando }
function enter(redraw) {
  const st = history.state || {}, h = location.hash || '#/', was = cur;
  if (redraw || st.k && was?.k === st.k) return shownK === was?.k ? { y: app.scrollTop, same: true } : { y: spots.get(was?.k)?.y || 0 };
  mark();
  if (st.k && spots.has(st.k)) { cur = { k: st.k, d: st.d || 0 }; again = null; return { y: spots.get(st.k).y, back: true }; }
  // nuova. Un k senza ricordi (0: ha preso il posto di quella di prima, go con replace; o ricordi persi) ha dietro le stesse pagine
  cur = { k: lastK = Math.max(lastK + 1, Date.now()), d: st.k != null ? st.d || 0 : was ? was.d + 1 : 0 };
  history.replaceState({ ...st, ...cur }, '');
  const from = again === h ? [...spots.values()].reverse().find(s => s.h === h) : null; again = null;
  spots.set(cur.k, { y: from?.y || 0, h, m: { ...from?.m } });
  if (spots.size > 80) spots.delete(spots.keys().next().value);
  return { y: from?.y || 0, back: !!from };
}
export const remember = (k, v) => { const s = cur && spots.get(cur.k); if (s) s.m[k] = v; };
export const recall = (k, other) => (cur && spots.get(cur.k)?.m[k]) ?? other;
// Indietro: la pagina di prima, se è dell'app; altrimenti quella che le sta sopra
export function goBack(fallback) { if (cur?.d > 0) history.back(); else go(fallback, { replace: true }); }
document.addEventListener('click', e => {
  const a = e.target.closest?.('[data-back]'); if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault(); goBack(a.getAttribute('href'));
});
// La pagina nuova prende il posto della vecchia in un colpo solo: lì, prima che si veda, la si porta al suo punto. Se per
// arrivarci manca contenuto (elenchi e grafici che crescono) si riprova finché c'è, per qualche secondo o fino al primo tocco.
let placed = null;
function place(y, still) {
  placed?.();
  const put = () => { if (Math.abs(app.scrollTop - y) > 1) app.scrollTop = y; }, stay = () => { y = app.scrollTop; }, hands = ['touchstart', 'wheel', 'keydown', 'pointerdown'];
  let grow = null, t = 0;
  const swap = new MutationObserver(() => {
    app.removeEventListener('scroll', stay); put(); if (still) settle();
    if (y < 1) return;
    grow ??= new ResizeObserver(put); grow.disconnect(); for (const e of app.children) grow.observe(e);
    if (!t) { hands.forEach(x => addEventListener(x, end, { passive: true, capture: true })); t = setTimeout(end, 5000); }
  });
  function end() { swap.disconnect(); grow?.disconnect(); clearTimeout(t); app.removeEventListener('scroll', stay); hands.forEach(x => removeEventListener(x, end, { capture: true })); if (placed === end) placed = null; }
  swap.observe(app, { childList: true }); if (still === 'here') app.addEventListener('scroll', stay, { passive: true });
  placed = end;
  return () => { swap.disconnect(); if (!grow) end(); };          // pagina pronta: si aspetta solo che cresca
}

// Le schermate caricano dati prima di disegnarsi: se nel frattempo si cambia pagina, quella
// vecchia non deve restare sopra la nuova né tenersi timer e mappe.
let routeSeq = 0, drawnSeq = 0;
// letture fatte dalla pagina mostrata: se arrivano dati diversi da quelli usati, la si ridisegna.
// Se arrivano mentre la pagina si sta ancora preparando (una sua lettura è più lenta delle altre),
// si aspetta che sia pronta: altrimenti resterebbe a schermo coi dati vecchi.
let shownReads = new Set(), loadingReads = null, late = false, softT = null;
// non mentre si scrive, si registra o c'è un pannello aperto (o si sta aprendo: data-busy): i dati nuovi si vedranno alla prossima apertura
const busy = () => !!document.querySelector('.dash:not(.follow), .sheet, .r3d, [data-busy], [data-radio]:not([data-radio=off])') || !!document.activeElement?.matches?.('input, textarea, select');
// (piegatema: il telefono è passato al tema scuro o ne è uscito, e i grafici hanno i colori di prima)
addEventListener('piegatema', () => redrawSoon());
export function redrawSoon() { clearTimeout(softT); softT = setTimeout(() => { if (!loadingReads && !busy()) route({ soft: true }); }, 60); }
// Un ridisegno parte da sé, mentre la pagina è in uso, e con la rete lenta ci mette secondi. Quella che si vede resta viva, coi suoi
// comandi, finché la nuova non ne prende il posto (takeover, un attimo prima che si scriva); se intanto si è aperto un pannello, o
// si sta scrivendo, resta lei. Chiusa subito, «Rivedi in 3D» toccato in quel momento non faceva niente.
let takeover = null;
const leave = () => { takeover = null; if (cleanup) { try { cleanup(); } catch {} cleanup = null; } };
const HTML = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
Object.defineProperty(app, 'innerHTML', { get() { return HTML.get.call(this); }, set(v) { takeover?.(); HTML.set.call(this, v); } });
api.onFresh(k => { if (loadingReads?.has(k)) late = true; else if (shownReads.has(k)) redrawSoon(); });
// animazioni d'entrata già finite (pagina ridisegnata al suo posto, o ritrovata tornando indietro: non è nuova)
function settle() {
  for (const a of app.getAnimations?.({ subtree: true }) || []) {
    try { if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish(); } catch {}
  }
}
// Pagina nuova: il suo titolo va anche nella scheda del browser e nella cronologia. Se il comando toccato non c'è più
// (era nella pagina di prima) chi usa la tastiera o un lettore di schermo riparte dal titolo, non dal nulla.
const NAME = document.title = $t('Piega · telemetria moto');
function entitle(moved) {
  const h = app.querySelector('h1'), t = h?.textContent.trim();
  document.title = t && t !== 'Piega' ? `${t} · Piega` : NAME;
  if (moved && h && (!document.activeElement || document.activeElement === document.body)) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}
// Ridisegna la pagina attuale passando dal router, così timer, canali e mappe della versione
// precedente vengono chiusi. Resta dov'è: dopo aver cambiato una cosa si guarda quella, non la cima.
export function refresh() { return route({ stay: true }); }
async function route({ soft = false, stay = false } = {}) {
  const seq = ++routeSeq, h = location.hash || '#/';
  const at = enter(soft || stay), still = !!at.same;
  if (soft) takeover = () => { if (busy()) throw new Error('pagina in uso'); leave(); }; else leave();
  for (const [rx, view, tab, open] of ROUTES) {
    const m = h.match(rx);
    if (!m) continue;
    if (!open && !me.id) {
      sessionStorage.setItem('piega_after', h);
      return go('#/accedi', { replace: true });
    }
    // la scheda toccata si accende subito
    if (!navEl.hidden && tab) showNav(tab);
    navWant = null;
    if (!soft) loading(true);
    setQuiet(still || at.back);
    const ready = place(at.y, still ? 'here' : at.back);
    const reads = loadingReads = new Set();
    late = false; api.trackReads(reads);
    try {
      const c = await view(app, { params: m.slice(1), tab });
      if (seq === routeSeq) { loading(false); api.trackReads(null); setQuiet(false); }
      if (seq !== routeSeq) {
        if (typeof c === 'function') { try { c(); } catch {} }
        // la pagina attuale era già pronta e questa l'ha coperta: va ridisegnata
        if (drawnSeq === routeSeq) route({ stay: true });
        return;
      }
      if (takeover) leave();                    // non si è scritta: porta altrove
      ready(); shownK = cur?.k; entitle(!still && drawnSeq > 0); drawnSeq = seq;
      shownReads = reads; loadingReads = null;
      if (navWant == null) showNav(null);
      if (typeof c === 'function') cleanup = c; toastFit();
      if (late) redrawSoon();
    } catch (e) {
      if (seq !== routeSeq) return;  // errore di una pagina già lasciata: non va mostrato
      loading(false); api.trackReads(null); setQuiet(false); loadingReads = null;
      // dati nuovi non arrivati (rete assente), o pagina in uso: resta quella che c'era
      if (soft) { takeover = null; placed?.(); return; }
      drawnSeq = seq; shownK = cur?.k;
      console.error(e);
      app.innerHTML = `<div class="page narrow">${topbar($t('Non si è aperta'), '#/')}<p class="lead">${esc(api.errText(e))}</p><button class="btn primary" id="again">${$t('Riprova')}</button></div>${me.id ? nav(tab) : ''}`;
      $('#again').onclick = () => location.reload(); entitle(false); await null; ready();
    }
    return;
  }
  go('#/', { replace: true });
}

let realtime = null;
function listen() {
  realtime?.close(); realtime = null;
  if (!me.id) return;
  realtime = api.channel('me-' + me.id, {}, ch => ch
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${me.id}` }, p => {
      setUnread(unread + 1);
      const n = p.new;
      toast(n.title);
      if (n.kind === 'alert') { if (document.querySelector('.dash:not(.follow)')) dashNotice(n); else go(n.url || '#/notifiche'); }
    })
    .subscribe());
  api.unreadCount().then(setUnread).catch(() => {});
}

export function afterLogin() {
  listen();
  api.syncPush().catch(() => {});
  api.uploadPending().then(n => { if (n) toast(n === 1 ? $t('Giro caricato') : $t`${n} giri caricati`); });
  const next = sessionStorage.getItem('piega_after');
  sessionStorage.removeItem('piega_after');
  go(next && next !== '#/accedi' ? next : '#/', { replace: true });
}

async function boot() {
  if ('serviceWorker' in navigator) {
    // versione nuova dell'app installata in sottofondo: si ricarica appena non disturba (mai durante
    // un giro, con un pannello aperto o mentre si scrive). Al primo avvio non c'è niente da ricaricare.
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had) return;
      const safe = () => !document.querySelector('.dash:not(.follow), .sheet, .alarm, .r3d, [data-radio]:not([data-radio=off])') && !document.activeElement?.matches?.('input, textarea, select');
      if (safe()) location.reload();
      else { const t = setInterval(() => { if (safe()) { clearInterval(t); location.reload(); } }, 2000); }
    });
    // prima visita: il dizionario è arrivato quando il service worker non c'era ancora. Richiesto adesso passa da lui, che lo tiene
    if (!had && LANG !== 'it') navigator.serviceWorker.addEventListener('controllerchange', () => fetch(new URL(`./lang/${LANG}.js`, import.meta.url)).catch(() => {}), { once: true });
    navigator.serviceWorker.register('./sw.js').catch(e => console.warn('sw', e));
    navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.url) go(e.data.url); });
  }
  app.innerHTML = `<div class="boot">${LOGO}</div>`;
  await api.loadMe().catch(() => {});
  sb.auth.onAuthStateChange((ev) => {
    if (ev !== 'SIGNED_OUT' || !me.id) return;
    // accesso revocato (password cambiata altrove) o uscita: si torna al login, ma non durante una
    // registrazione: il giro resta sul telefono e si carica dopo il nuovo accesso
    me.id = null; me.profile = null; me.hasCode = null; api.forget(); spots.clear(); listen();
    if (!document.querySelector('.dash:not(.follow)') && location.hash !== '#/accedi') { toast($t('Accedi di nuovo.')); go('#/accedi', { replace: true }); }
  });
  if (me.id) listen();
  window.addEventListener('hashchange', () => {
    // «Indietro» mentre si registra: record.js riporta subito avanti, la pagina sotto il cruscotto non cambia
    if (history.state?.k && document.querySelector('.dash:not(.follow)')) return;
    closeSheets(); route();
  });
  // ?go=#/... dalle notifiche quando l'app era chiusa
  const q = new URLSearchParams(location.search).get('go');
  if (q) { history.replaceState(null, '', location.pathname + q); }
  await route();
  if (me.id) {
    // dati delle altre schede in anticipo: al primo tocco si aprono subito
    setTimeout(() => { if (me.id) for (const f of [api.myRides, api.sharedWithMe, api.myGroups, api.notifications, api.myInvites]) f().catch(() => {}); }, 1500);
    api.uploadPending().then(n => { if (n) toast(n === 1 ? $t('Giro caricato') : $t`${n} giri caricati`); });
    api.syncPush().catch(() => {});
    // posizione live rimasta accesa da una registrazione chiusa male: se non c'è niente da
    // riprendere, si spegne (se c'è, decide chi riprende o salva il giro)
    if (!(await checkInterrupted())) api.stopStalePosition().catch(() => {});
  }
}
boot();

// per le altre schermate
export { idb, ago };
