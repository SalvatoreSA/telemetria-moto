// Se il sito rifiuta un file (GitHub Pages lo fa ogni tanto, nei minuti dopo una pubblicazione) la pagina restava bianca, senza
// mappe o senza stile, e chi apriva Piega per la prima volta non sapeva perché. Si ricarica da sola una volta; se non basta lo si
// dice, con un tasto per riprovare. È uno script semplice, il primo della pagina: deve funzionare quando gli altri mancano, quindi
// niente import e niente classi di app.css. Chi ha già l'app sul telefono non passa di qui: i file li dà il service worker.
(() => {
  const KEY = 'piega_avvio';
  // qui il dizionario (js/i18n.js) non c'è ancora: le due frasi che servono stanno in fila
  const TELL = { it: ['Piega non si è caricata tutta: il sito in questo momento non risponde. Riprova fra poco.', 'Riprova'], en: ['Piega did not load completely: the site is not responding right now. Try again shortly.', 'Try again'],
    de: ['Piega wurde nicht ganz geladen: die Seite antwortet gerade nicht. Versuch es gleich noch mal.', 'Noch mal'], fr: ['Piega ne s\'est pas chargée en entier\u00a0: le site ne répond pas en ce moment. Réessaie dans un instant.', 'Réessayer'],
    es: ['Piega no se ha cargado entera: el sitio no responde en este momento. Inténtalo de nuevo en un momento.', 'Reintentar'] };
  const mine = () => { let c = ''; try { c = localStorage.getItem('piega_lingua') || ''; } catch {} return TELL[c] || TELL[(navigator.languages || [navigator.language]).map(l => String(l).slice(0, 2)).find(l => TELL[l])] || TELL.en; };
  // Tema scuro (js/theme.js): si accende prima che la pagina si disegni, se no per un attimo è bianca
  const night = matchMedia('(prefers-color-scheme: dark)');
  window.piegaTema = () => {
    let t = ''; try { t = localStorage.getItem('piega_tema') || ''; } catch {}
    const d = document.documentElement, on = t === 'scuro' || (t === 'auto' && night.matches); if ((d.dataset.theme === 'dark') === on) return;
    if (on) d.dataset.theme = 'dark'; else delete d.dataset.theme;
    dispatchEvent(new Event('piegatema'));
  };
  window.piegaTema(); night.addEventListener?.('change', window.piegaTema);
  const tell = () => {
    const box = document.createElement('div'), p = document.createElement('p'), b = document.createElement('button');
    box.id = 'avvio'; box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:16px;right:16px;bottom:max(24px,env(safe-area-inset-bottom));z-index:9999;max-width:420px;margin:0 auto;padding:16px;background:#111214;color:#fff;font:16px/1.4 system-ui,sans-serif';
    p.textContent = mine()[0]; p.style.margin = '0 0 12px';
    b.type = 'button'; b.textContent = mine()[1]; b.style.cssText = 'min-height:44px;padding:0 20px;border:0;background:#fff;color:#111214;font:600 16px system-ui,sans-serif';
    b.onclick = () => location.reload(); box.append(p, b); document.body.append(box);
  };
  let gone = false;
  const lost = e => {
    const el = e?.target;      // i moduli chiesti in anticipo (modulepreload) non contano: il browser li richiede da solo
    if (e && !(el instanceof HTMLScriptElement || (el instanceof HTMLLinkElement && el.rel === 'stylesheet'))) return;
    if (gone) return; gone = true; removeEventListener('error', lost, true);
    let again = false;         // una volta sola al minuto; se il browser non lascia segnarlo, mai: girerebbe a vuoto
    try { const t = Date.now(), last = +sessionStorage.getItem(KEY) || 0; sessionStorage.setItem(KEY, t); again = navigator.onLine && t - last > 60000; } catch {}
    if (again) setTimeout(() => location.reload(), 700);
    else if (document.body) tell(); else addEventListener('DOMContentLoaded', tell);
  };
  addEventListener('error', lost, true);
  window.piegaPersa = () => lost();       // l'app vera la apre js/main.js: se non ci riesce lo dice qui
  addEventListener('load', () => removeEventListener('error', lost, true));
})();
