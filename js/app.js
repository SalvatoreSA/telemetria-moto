// Piega: avvio, navigazione e schermate comuni.
import * as api from './api.js';
import { sb, me } from './api.js';
import { $, esc, go, toast, toastBox, I, LOGO, ago, setQuiet, isStandalone } from './ui.js';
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
  [/^#\/garage$/, viewGarage, 'home'],
];

// Barra in basso: una sola, fuori dalle pagine. Non si ricrea a ogni pagina e la scheda toccata si
// accende subito, prima che arrivino i dati. Le pagine la chiedono con nav(scheda) nel loro HTML.
// Resta la stessa per tutta la visita: un gestore messo per sbaglio da una pagina (con un selettore troppo largo) non se ne va
// più. Perciò la sua etichetta (data-bar) non la usa nessun altro: lo controlla scripts/controlla.mjs.
const navEl = document.createElement('nav');
navEl.className = 'nav'; navEl.hidden = true;
document.body.appendChild(navEl);
let navWant = null;
function showNav(active) {
  if (active == null) { navEl.hidden = true; return; }
  if (!navEl.firstChild) {
    const a = (h, k, icon, label) => `<a href="${h}" data-bar="${k}">${icon}<span>${label}</span></a>`;
    navEl.innerHTML = `<a href="#/" class="nside nbrand" aria-label="Piega">${LOGO}<b>Piega</b></a>` + a('#/', 'home', I.home, 'Home') + a('#/giri', 'rides', I.rides, 'Giri') + a('#/esplora', 'explore', I.explore, 'Esplora') + a('#/gruppi', 'groups', I.group, 'Gruppi') + a('#/notifiche', 'bell', I.bell, 'Avvisi')
      + `<a href="#/impostazioni" class="nside nset" data-bar="settings">${I.gear}<span>Impostazioni</span></a>`;
    setUnread(unread);
  }
  navEl.hidden = false;
  for (const el of navEl.children) {
    const on = el.dataset.bar === active;
    if (el.classList.contains('on') === on) continue;
    el.classList.toggle('on', on);
    if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
  }
}
export function nav(active) { navWant = active; showNav(active); return ''; }
export function topbar(title, back) {
  return `<div class="top">${back ? `<a class="btn icon ghost" href="${back}" aria-label="Indietro">${I.back}</a>` : ''}<h1>${esc(title)}</h1></div>`;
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

// Le schermate caricano dati prima di disegnarsi: se nel frattempo si cambia pagina, quella
// vecchia non deve restare sopra la nuova né tenersi timer e mappe.
let routeSeq = 0, drawnSeq = 0;
// letture fatte dalla pagina mostrata: se arrivano dati diversi da quelli usati, la si ridisegna.
// Se arrivano mentre la pagina si sta ancora preparando (una sua lettura è più lenta delle altre),
// si aspetta che sia pronta: altrimenti resterebbe a schermo coi dati vecchi.
let shownReads = new Set(), loadingReads = null, late = false, softT = null;
const redrawSoon = () => {
  clearTimeout(softT);
  softT = setTimeout(() => {
    // non mentre si scrive o con un pannello aperto: i dati nuovi si vedranno alla prossima apertura
    if (document.querySelector('.sheet, .r3d, [data-radio]:not([data-radio=off])') || document.activeElement?.matches?.('input, textarea, select')) return;
    route({ soft: true });
  }, 60);
};
api.onFresh(k => { if (loadingReads?.has(k)) late = true; else if (shownReads.has(k)) redrawSoon(); });
// animazioni d'entrata già finite (pagina ridisegnata al suo posto, non nuova)
function settle() {
  for (const a of app.getAnimations?.({ subtree: true }) || []) {
    try { if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish(); } catch {}
  }
}
// Pagina nuova: il suo titolo va anche nella scheda del browser e nella cronologia. Se il comando toccato non c'è più
// (era nella pagina di prima) chi usa la tastiera o un lettore di schermo riparte dal titolo, non dal nulla.
const NAME = document.title;
function entitle(moved) {
  const h = app.querySelector('h1'), t = h?.textContent.trim();
  document.title = t && t !== 'Piega' ? `${t} · Piega` : NAME;
  if (moved && h && (!document.activeElement || document.activeElement === document.body)) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}
// Ridisegna la pagina attuale passando dal router, così timer, canali e mappe della versione
// precedente vengono chiusi.
export function refresh() { return route(); }
async function route(opts) {
  const soft = opts?.soft === true;
  const seq = ++routeSeq;
  const h = location.hash || '#/';
  const keepY = app.scrollTop;
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  for (const [rx, view, tab, open] of ROUTES) {
    const m = h.match(rx);
    if (!m) continue;
    if (!open && !me.id) {
      sessionStorage.setItem('piega_after', h);
      return go('#/accedi');
    }
    // la scheda toccata si accende subito
    if (!navEl.hidden && tab) showNav(tab);
    navWant = null;
    if (!soft) { app.scrollTop = 0; loading(true); }
    setQuiet(soft);
    const reads = loadingReads = new Set();
    late = false; api.trackReads(reads);
    try {
      const c = await view(app, { params: m.slice(1), tab });
      if (seq === routeSeq) { loading(false); api.trackReads(null); setQuiet(false); }
      if (seq !== routeSeq) {
        if (typeof c === 'function') { try { c(); } catch {} }
        // la pagina attuale era già pronta e questa l'ha coperta: va ridisegnata
        if (drawnSeq === routeSeq) route();
        return;
      }
      entitle(!soft && drawnSeq > 0); drawnSeq = seq;
      shownReads = reads; loadingReads = null;
      if (navWant == null) showNav(null);
      if (soft) { settle(); app.scrollTop = keepY; }
      if (typeof c === 'function') cleanup = c;
      if (late) redrawSoon();
    } catch (e) {
      if (seq !== routeSeq) return;  // errore di una pagina già lasciata: non va mostrato
      loading(false); api.trackReads(null); setQuiet(false); loadingReads = null;
      // dati nuovi non arrivati (rete assente): resta la pagina che c'era
      if (soft) return;
      drawnSeq = seq;
      console.error(e);
      app.innerHTML = `<div class="page">${topbar('Ops', '#/')}<p class="err">${esc(api.errText(e))}</p><button class="btn" id="again">Riprova</button></div>${me.id ? nav(tab) : ''}`;
      $('#again').onclick = () => location.reload(); entitle(false);
    }
    return;
  }
  go('#/');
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
  api.uploadPending().then(n => { if (n) toast(n === 1 ? 'Giro caricato' : `${n} giri caricati`); });
  const next = sessionStorage.getItem('piega_after');
  sessionStorage.removeItem('piega_after');
  go(next && next !== '#/accedi' ? next : '#/');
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
    navigator.serviceWorker.register('./sw.js').catch(e => console.warn('sw', e));
    navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.url) go(e.data.url); });
  }
  app.innerHTML = `<div class="auth" style="text-align:center"><div class="logo" style="margin:30vh auto 0">${LOGO}</div></div>`;
  await api.loadMe().catch(() => {});
  sb.auth.onAuthStateChange((ev) => {
    if (ev !== 'SIGNED_OUT' || !me.id) return;
    // accesso revocato (password cambiata altrove) o uscita: si torna al login, ma non durante una
    // registrazione: il giro resta sul telefono e si carica dopo il nuovo accesso
    me.id = null; me.profile = null; me.hasCode = null; api.forget(); listen();
    if (!document.querySelector('.dash:not(.follow)') && location.hash !== '#/accedi') { toast('Accedi di nuovo.'); go('#/accedi'); }
  });
  if (me.id) listen();
  window.addEventListener('hashchange', route);
  // ?go=#/... dalle notifiche quando l'app era chiusa
  const q = new URLSearchParams(location.search).get('go');
  if (q) { history.replaceState(null, '', location.pathname + q); }
  await route();
  if (me.id) {
    // dati delle altre schede in anticipo: al primo tocco si aprono subito
    setTimeout(() => { if (me.id) for (const f of [api.myRides, api.sharedWithMe, api.myGroups, api.notifications, api.myInvites]) f().catch(() => {}); }, 1500);
    api.uploadPending().then(n => { if (n) toast(n === 1 ? 'Giro caricato' : `${n} giri caricati`); });
    api.syncPush().catch(() => {});
    // posizione live rimasta accesa da una registrazione chiusa male: se non c'è niente da
    // riprendere, si spegne (se c'è, decide chi riprende o salva il giro)
    if (!(await checkInterrupted())) api.stopStalePosition().catch(() => {});
  }
}
boot();

// per le altre schermate
export { idb, ago };
