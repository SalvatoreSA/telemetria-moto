// Margini dello schermo per l'app aggiunta alla Home su iPhone.
// A tutto schermo la pagina dovrebbe coprire tutto il display, con iOS che segnala la tacca in alto
// (safe-area-inset-top) e la barretta Home in basso (safe-area-inset-bottom, 34 px). Alcune versioni
// di iOS però danno alla pagina un'area più corta dello schermo, che finisce già sopra la barretta,
// e segnalano comunque i 34 px: sommati, la barra in basso sale e resta uno spazio vuoto sotto, come
// se ci fosse ancora la barra del browser. Qui si misura dove cade davvero il fondo della pagina e si
// toglie dal margine la parte che è già fuori dalla pagina (variabile CSS --gap-b).

export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let pIns = null, pBot = null, last = null;
function probe(css) {
  const d = document.createElement('div');
  d.setAttribute('aria-hidden', 'true');
  d.style.cssText = 'position:fixed;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' + css;
  document.body.appendChild(d);
  return d;
}

export function fitScreen() {
  if (!pIns) { pIns = probe('top:0;padding-top:var(--env-t);padding-bottom:var(--env-b)'); pBot = probe('bottom:0'); }
  const cs = getComputedStyle(pIns);
  const envT = parseFloat(cs.paddingTop) || 0, envB = parseFloat(cs.paddingBottom) || 0;
  const land = window.matchMedia('(orientation: landscape)').matches;
  // su iPhone screen.width/height restano quelli in verticale: si sceglie il lato giusto
  const sh = land ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
  const bottom = pBot.getBoundingClientRect().top;  // dove cade "bottom: 0"
  const sa = standalone();
  let gap = 0;
  // la correzione vale solo se la pagina parte dal bordo alto dello schermo (tacca segnalata, o
  // in orizzontale dove la barra di stato non c'è); altrimenti lo spazio mancante è sopra, non sotto
  if (sa && isIOS && envB > 0 && (envT > 0 || land)) gap = Math.max(0, Math.min(envB, Math.round(sh - bottom)));
  if (gap < 2) gap = 0;
  if (gap !== last) { document.documentElement.style.setProperty('--gap-b', gap + 'px'); last = gap; }
  return { standalone: sa, ios: isIOS, land, envT, envB, screenH: sh, pageH: Math.round(bottom), gap };
}

export function watchScreen() {
  const run = () => fitScreen();
  run();
  // iOS aggiorna le misure con un po' di ritardo dopo l'avvio e dopo la rotazione
  setTimeout(run, 300); setTimeout(run, 1200);
  window.addEventListener('resize', run);
  window.addEventListener('orientationchange', () => { setTimeout(run, 100); setTimeout(run, 600); });
  window.addEventListener('pageshow', run);
  window.visualViewport?.addEventListener('resize', run);
}
