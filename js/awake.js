// Schermo acceso mentre si registra: a schermo spento il telefono ferma GPS, sensori, posizione live e rilevamento caduta.
//
// Due strade. La prima è il blocco schermo del browser (wakeLock). Safari lo concede solo dentro un tocco; dopo il primo sì lo
// ridà anche da solo, finché la pagina resta aperta. Perciò si chiede al tocco su «Via», prima di ogni attesa: chiesto dopo la
// domanda sui sensori (si ripresenta a ogni avvio dell'app, e coi guanti passano i pochi secondi che un tocco vale) veniva
// rifiutato, e lo schermo si spegneva per tutto il giro. Se manca si richiede a ogni tocco, e il cruscotto lo dice.
//
// La seconda è un video senza suono, dove il blocco non c'è o dice di sì e non ha effetto (succede nell'app aggiunta alla Home,
// sui telefoni che non si aggiornano più). Safari tiene acceso lo schermo solo per un video con l'audio attivo e che non si
// ripete da solo: quello di prima era muto e in «loop», quindi non serviva a niente. Con la sessione audio «ambient» non ferma
// la musica né il navigatore. Che il blocco qui non abbia effetto non si indovina dal telefono: lo si impara, vedi `asleep`.
//
// Il video dura venti minuti apposta. Ogni volta che un video ricomincia, l'iPhone ferma la pagina 50-190 ms, sensori compresi: con
// quello di 4 secondi succedeva ogni 4,06 s per tutto il giro (23/12/2026: 266 blocchi in due giri, 258 a quel passo esatto).
const LEARNT = 'piega_schermo';          // '1': qui il blocco non ha effetto; '0': si è visto che ce l'ha
const PROOF_MS = 330e3;                  // più dello spegnimento automatico più lungo che si può scegliere su un iPhone, 5 minuti
let on = false, lock = null, asking = false, why = '', video = null, clip = null, tick = null, opt = {}, last = null;
let touched = 0, since = 0, lost = -1e9;       // ultimo tocco; da quando lo schermo è acceso e tenuto; quando il blocco è finito

const now = () => performance.now(), hasLock = () => 'wakeLock' in navigator, seen = () => document.visibilityState === 'visible';
const learnt = () => { try { return localStorage.getItem(LEARNT); } catch { return null; } };
const learn = v => { try { if (v) localStorage.setItem(LEARNT, v); else localStorage.removeItem(LEARNT); } catch {} };
const byVideo = () => !hasLock() || learnt() === '1';
const locked = () => !!lock && !lock.released, playing = () => !!video && !video.paused;
// lo schermo resta acceso?
export const awake = () => (byVideo() ? playing() : locked());
const tell = () => { const a = awake(); if (on && a !== last) { last = a; opt.change?.(a, a ? (byVideo() ? 'video' : 'blocco') : why); } };

// Il video serve solo a qualcuno: lo si prepara prima del tocco, perché nel tocco deve già poter partire (anche senza rete)
export function readyAwake() {
  if (byVideo() && !clip) fetch('vendor/keepawake.mp4').then(r => r.blob()).then(b => { clip = URL.createObjectURL(b); }).catch(() => {});
}
function play() {
  if (video?.error) { video.remove(); video = null; }          // chiesto alla rete quando non c'era: si ricomincia, con la copia se è arrivata
  if (!video) {
    video = document.createElement('video');
    video.className = 'keepawake'; video.playsInline = true; video.tabIndex = -1; video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true');
    video.src = clip || 'vendor/keepawake.mp4';
    // lo si riporta indietro una volta sola, poco prima della fine: mai con «loop», e mai più spesso di così
    video.addEventListener('timeupdate', () => { if (video?.duration > 60 && video.currentTime > video.duration - 5) video.currentTime = 0; });
    video.addEventListener('ended', () => { if (on) play(); });
    for (const e of ['pause', 'playing']) video.addEventListener(e, tell);
    document.body.appendChild(video);
  }
  try { if (navigator.audioSession?.type === 'auto') navigator.audioSession.type = 'ambient'; } catch {}
  video.play().then(tell, tell);
}

// Da chiamare dentro il tocco che fa partire il giro. change(acceso, come o perché no) a ogni cambio; moving(): si è in marcia?
export function keepAwake(o = {}) {
  Object.assign(opt, o); on = true;
  if (byVideo() && !playing()) { readyAwake(); play(); }
  if (hasLock() && !locked() && !asking) {
    asking = true;
    navigator.wakeLock.request('screen').then(l => {
      lock = l; since = now();
      l.addEventListener('release', () => { lost = now(); tell(); if (on && seen()) setTimeout(again, 1000); });
      if (!on) l.release().catch(() => {});
    }, e => { why = e.name || 'rifiutato'; }).then(() => { asking = false; tell(); });
  }
  tick ??= setInterval(again, 10000);
  tell();
}
function again() {
  if (!on || !seen()) return;
  if (!awake()) keepAwake();
  // tanto tempo senza toccarlo ed è ancora acceso: qui il blocco ha effetto
  else if (!byVideo() && now() - Math.max(touched, since) > PROOF_MS) learn('0');
}
export function releaseAwake() {
  on = false; opt = {}; last = null; clearInterval(tick); tick = null;
  if (locked()) lock.release().catch(() => {}); lock = null;
  if (video) { video.pause(); video.remove(); video = null; try { if (navigator.audioSession?.type === 'ambient') navigator.audioSession.type = 'auto'; } catch {} }
}
for (const e of ['touchend', 'click', 'keydown']) document.addEventListener(e, () => { touched = now(); again(); }, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (on) (seen() ? again : asleep)(); });
// Spento da solo in marcia, senza toccare niente da un pezzo e col blocco che diceva di sì: qui il blocco non ha effetto, e da
// adesso si usa il video. Dove si era visto che ce l'ha può essere stata una telefonata: ce ne vogliono due di fila. Solo dove la
// sessione audio si può scegliere: altrove un video col suono fermerebbe la musica.
function asleep() {
  const t = now(); if (!navigator.audioSession || !(locked() || t - lost < 1500) || t - Math.max(touched, since) < 25000 || !opt.moving?.()) return;
  learn(learnt() === '0' ? '' : '1');
}
