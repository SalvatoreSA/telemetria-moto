// Di quanto si sporge il pilota, in centimetri: il baricentro del corpo rispetto al piano della moto, + all'interno della curva.
//
// In curva la forza che si sente (gravità e centrifuga insieme) passa per il punto d'appoggio e per il baricentro di moto e
// pilota. Se il pilota è in linea con la moto il baricentro sta sul suo piano; se si sporge, di lato. L'angolo fra la forza e quel
// piano lo misura l'accelerometro (b nei campioni, js/recorder.js). Manca un pezzo: una gomma è tonda e in piega appoggia di
// lato, perciò anche chi sta fermo in sella vede la moto piegata 2-3° più della forza. Con t raggio del profilo delle gomme, h
// altezza del baricentro, d l'angolo misurato e f la piega della forza, il baricentro è spostato di
//     y = (h − t)·tan d + t·sin f / cos d
// e tutto lo spostamento viene dal corpo, che è la parte più leggera: moltiplicato per massa totale / massa del pilota.
// Misurato: l'angolo. Tipici: peso e misure della moto per tipo, 80 kg di pilota vestito. Verifica in docs/SENSORI.md.
import { lookOf } from './bikes.js';
import { $t } from './i18n.js';

const RAD = Math.PI / 180, RIDER = 80;
// per tipo di moto: peso in ordine di marcia (kg), altezza da terra del baricentro della moto e del pilota in sella (m), gomma davanti e dietro (mm)
const TYPE = {
  naked: [205, 0.5, 1.1, 120, 180], sport: [198, 0.52, 1.04, 120, 180], touring: [260, 0.52, 1.1, 120, 180], adventure: [235, 0.58, 1.22, 110, 150],
  motard: [130, 0.57, 1.2, 120, 150], classic: [205, 0.48, 1.1, 100, 130], cruiser: [280, 0.42, 0.98, 130, 180], scooter: [160, 0.42, 1.04, 120, 150],
};
const PROFILE = 0.54;      // raggio del profilo di una gomma stradale, in larghezze
export function bikeSpec(look, rearMm = 0) {
  const [m, hb, hr, front, rear] = TYPE[lookOf(look).kind], M = m + RIDER;
  return { h: (m * hb + RIDER * hr) / M, t: PROFILE * (front + (rearMm || rear)) / 2000, k: M / RIDER };
}
// cm verso l'interno da: angolo fra forza e moto, piega della moto (° verso l'interno tutti e due)
export function bodyCm(off, lean, { h, t, k }) { const d = off * RAD; return 100 * k * ((h - t) * Math.tan(d) + t * Math.sin((lean + off) * RAD) / Math.cos(d)); }

// I giri di prima (senza b) hanno solo la piega richiesta e quella rifinita: la loro differenza vale all'incirca lo stesso, ma nei giri veri sta
// 1,1° più in alto e oltre i 75 km/h non è affidabile. Si usa lo stesso, dicendo che il margine è più largo.
const OLD = 1.1, FAST = 75;
export const hasBody = samples => samples.some(p => p.b != null);

// Curva per curva: [{ cm, err }] o null dove non si sa; left, right, all: { cm, err, n } sul giro (mediana pesata sulla durata). rough: stima larga
export function rideBody(samples, cv, look = null, rearMm = 0) {
  const spec = bikeSpec(look, rearMm), rough = !hasBody(samples);
  const list = cv.map(c => {
    let s = 0, w = 0, n = 0;
    for (let i = c.i0; i <= c.i1; i++) {
      const p = samples[i], l = c.dir * p.l, off = rough ? (p.k == null || p.s < 25 || p.s > FAST || Math.abs(p.k) < 10 ? null : c.dir * (p.k - p.l) - OLD) : p.b == null ? null : c.dir * p.b; if (off == null || l < 8 || p.ng) continue;
      s += l * bodyCm(off, l, spec); w += l; n++;       // conta di più dove si piega di più
    }
    if (n < 10) return null;
    return { cm: Math.max(-25, Math.min(30, s / w)), err: Math.round((rough ? 6 : 4) * Math.sqrt(1 + 12 / n)), n };
  });
  const side = f => {
    const a = list.map((r, i) => r && f(cv[i]) && r).filter(Boolean).sort((x, y) => x.cm - y.cm), tot = a.reduce((s, r) => s + Math.min(60, r.n), 0); if (a.length < 3) return null;
    let q = 0; for (const r of a) { q += Math.min(60, r.n); if (q >= tot / 2) return { cm: r.cm, err: rough ? 6 : 4, n: a.length }; }
  };
  return { list, rough, left: side(c => c.dir < 0), right: side(c => c.dir > 0), all: side(() => true) };
}

// Per il replay: centimetri campione per campione (+ a destra). Ogni curva ha il suo valore; il corpo ci arriva mentre la moto scende e torna su
// all'uscita, con la calma di un movimento vero
export function bodyTrack(samples, cv, body) {
  const n = samples.length; let a = new Float32Array(n);
  cv.forEach((c, k) => { const r = body.list[k]; if (r) a.fill(c.dir * r.cm, Math.max(0, c.i0 - 3), Math.min(n, c.i1 - 2)); });
  for (let pass = 0; pass < 2; pass++) {
    const S = new Float64Array(n + 1), o = new Float32Array(n); for (let i = 0; i < n; i++) S[i + 1] = S[i] + a[i];
    for (let i = 0; i < n; i++) { const h = Math.min(6, i, n - 1 - i); o[i] = (S[i + h + 1] - S[i - h]) / (2 * h + 1); } a = o;
  }
  return a;
}

// «6 cm dentro», «in linea con la moto»
export const bodyWord = cm => { const v = Math.round(cm); return v ? `${Math.abs(v)} cm ${v > 0 ? $t('dentro') : $t('fuori')}` : $t('in linea con la moto'); };

// La spiegazione, la stessa nella pagina del giro e nel replay
export const bodyHelp = rough => `<h2>${$t('Quanto ti sporgi')}</h2>
  <p>${$t`Di quanti centimetri il baricentro del corpo sta all'interno della curva rispetto al piano della moto. Zero vuol dire in linea con la moto; fuori, che la moto è più piegata di te.`}</p>
  <dl class="say">
    <div><dt>${$t('Da dove viene')}</dt><dd>${$t`In curva la forza che senti passa per le gomme e per il baricentro. L'accelerometro dice quanto sta di lato rispetto alla moto: da lì, coi pesi tipici del tuo tipo di moto e un pilota di 80 kg, escono i centimetri.`}</dd></div>
    <div><dt>${$t('Quanto è precisa')}</dt><dd>${rough ? $t('Questo giro è di quando l\'app non teneva questa misura: si ricava da piega e velocità, circa ±7 cm in una curva e ±6 sul giro.') : $t('È una stima: circa ±5 cm in una curva, ±4 sul giro.')} ${$t`Il confronto fra un giro e l'altro è più preciso del numero da solo; fra destra e sinistra guarda le differenze oltre i 4 cm.`}</dd></div>
    <div><dt>${$t`Per farsi un'idea`}</dt><dd>${$t('Testa e spalle dentro: 4-6 cm. Mezza sella fuori: circa 12. In pista, col ginocchio a terra: 15 o più.')}</dd></div>
    <div><dt>${$t('Nel replay 3D')}</dt><dd>${$t`La linea a tratto e punto è l'asse della moto, il cerchio a quattro spicchi il baricentro del corpo: la distanza fra i due sono quei centimetri. Il gesto, prima le spalle e poi il bacino, è disegnato.`}</dd></div>
  </dl>`;
