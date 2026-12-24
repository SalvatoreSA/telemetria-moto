// Quanto bordo della gomma dietro non ha mai toccato. Stima grossolana, e va detta così: una gomma stradale
// arriva al bordo attorno ai 50 gradi (fra 45 e 55 secondo profilo, pressione, peso e corpo) e il punto
// d'appoggio si sposta in proporzione alla piega. Il raggio del profilo è circa 0,58 volte la larghezza.
import { $t } from './i18n.js';
import { fmtUp } from './ui.js';
const EDGE = 50, R = 0.58;
export const edgeLeft = (w, lean) => Math.max(0, w * R * (EDGE - lean) * Math.PI / 180);      // mm
const cm = mm => { const v = Math.round(mm / 5) / 2; return v < 0.5 ? $t('quasi niente') : $t`circa ${fmtUp(v, 1)} cm`; };
export function tyreHtml(w, l, r) {
  const a = edgeLeft(w, l), b = edgeLeft(w, r), x = v => (v / EDGE * 50), L = Math.min(50, x(l)), D = Math.min(50, x(r));
  const cut = []; for (let k = -46; k < 50; k += 8) cut.push(`<path d="M${50 + k} 0l${k < 0 ? 3 : -3} 13M${50 + k + 4} 13l${k < 0 ? 3 : -3} 13" stroke="#7d8087" stroke-width=".5"/>`);
  return `<div class="tyre"><svg viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="26" fill="#d2d2cb"/><rect x="${50 - L}" width="${L + D}" height="26" fill="#2a2c31"/>${cut.join('')}<path d="M${50 - L} 0v26M${50 + D} 0v26" stroke="var(--max)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <div class="row"><span>${$t`a sinistra <b>${cm(a)}</b>`}</span><span>${$t`a destra <b>${cm(b)}</b>`}</span></div></div>`;
}
