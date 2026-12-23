// Se il sito rifiuta un file (GitHub Pages lo fa ogni tanto, nei minuti dopo una pubblicazione) la pagina restava bianca, senza
// mappe o senza stile, e chi apriva Piega per la prima volta non sapeva perché. Si ricarica da sola una volta; se non basta lo si
// dice, con un tasto per riprovare. È uno script semplice, il primo della pagina: deve funzionare quando gli altri mancano, quindi
// niente import e niente classi di app.css. Chi ha già l'app sul telefono non passa di qui: i file li dà il service worker.
(() => {
  const KEY = 'piega_avvio';
  const tell = () => {
    const box = document.createElement('div'), p = document.createElement('p'), b = document.createElement('button');
    box.id = 'avvio'; box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:16px;right:16px;bottom:max(24px,env(safe-area-inset-bottom));z-index:9999;max-width:420px;margin:0 auto;padding:16px;background:#111214;color:#fff;font:16px/1.4 system-ui,sans-serif';
    p.textContent = 'Piega non si è caricata tutta: il sito in questo momento non risponde. Riprova fra poco.'; p.style.margin = '0 0 12px';
    b.type = 'button'; b.textContent = 'Riprova'; b.style.cssText = 'min-height:44px;padding:0 20px;border:0;background:#fff;color:#111214;font:600 16px system-ui,sans-serif';
    b.onclick = () => location.reload(); box.append(p, b); document.body.append(box);
  };
  const lost = e => {
    const el = e.target;       // i moduli chiesti in anticipo (modulepreload) non contano: il browser li richiede da solo
    if (!(el instanceof HTMLScriptElement || (el instanceof HTMLLinkElement && el.rel === 'stylesheet'))) return;
    removeEventListener('error', lost, true);
    let again = false;         // una volta sola al minuto; se il browser non lascia segnarlo, mai: girerebbe a vuoto
    try { const t = Date.now(), last = +sessionStorage.getItem(KEY) || 0; sessionStorage.setItem(KEY, t); again = navigator.onLine && t - last > 60000; } catch {}
    if (again) setTimeout(() => location.reload(), 700);
    else if (document.body) tell(); else addEventListener('DOMContentLoaded', tell);
  };
  addEventListener('error', lost, true);
  addEventListener('load', () => removeEventListener('error', lost, true));
})();
