// Il cruscotto girato, da mettere sullo schermo del telefono ripreso davvero: window.disegna(secondi dalla corda della curva)
import { Cruscotto } from './cruscotto.js'; import { lago } from './dati.js';
const m = await lago(), t0 = m.S[m.c.apex].t, da = Math.round(t0 / 100) - 90, S = m.S.slice(da), box = document.getElementById('schermo');
const k = new Cruscotto(box, S, { centro: [t0 - 4000, t0 + 9000], zoom: 16 }); k.d.classList.add('land'); await k.mappa(); window.info = { piega: m.c.lean, t0, massimi: k.mx[90 + 20].map(x => +x.toFixed(1)) };
window.disegna = t => { const p = k.disegna(t0 + t * 1000, { dist: 6400, clock: t0 + t * 1000 }); return [p.s, p.l]; }; window.pronto = true;
