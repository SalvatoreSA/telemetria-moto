// Calibrazione da soli sui giri veri: rigioca la registrazione diagnostica come se il telefono non fosse
// mai stato calibrato e confronta la piega con quella del giro calibrato da fermi.
//   node test/autocal.mjs diag-….json.gz [altri…]     (ogni file circa 10 s)
import { readDiag, replay } from './replay.mjs';
import { curves, stats } from '../js/track.js';

const RAD = Math.PI / 180;
const log = console.log;
for (const f of process.argv.slice(2)) {
  const ref = replay(readDiag(f));
  const d = readDiag(f), calUp = d.meta.cal?.up;
  d.meta.cal = null; d.meta.gyro = null;
  const r = replay(d);
  const c = r.rec.cal;
  if (!c) { log(f.slice(-20), 'mai calibrato'); continue; }
  const ang = calUp ? Math.acos(Math.min(1, c.up.reduce((s, x, i) => s + x * calUp[i], 0))) / RAD : NaN;
  const at = r.samples.find(p => Math.abs(p.l) > 0.01)?.t / 1000;
  const m = new Map(ref.samples.map(p => [p.t, p]));
  let n = 0, s2 = 0, s1 = 0;
  for (const p of r.samples) { const q = m.get(p.t); if (q && p.t / 1000 > at && p.s > 20) { const e = p.l - q.l; n++; s1 += e; s2 += e * e; } }
  const a = stats(ref.samples), b = stats(r.samples);
  log(`${f.slice(-20)} calibrato da solo ${r.rec.autoCals} volte, piega dal ${Math.round(at)} s (curve perse prima: ${curves(ref.samples).filter(k => k.t / 1000 < at).length} su ${curves(ref.samples).length}); asse «su» a ${ang.toFixed(1)}° dalla calibrazione da fermi;`
    + ` differenza piega: media ${(s1 / n).toFixed(2)}°, rms ${Math.sqrt(s2 / n).toFixed(2)}°; massimi sx/dx ${b.max_lean_left}/${b.max_lean_right}° contro ${a.max_lean_left}/${a.max_lean_right}°; giri con calibrazione: ricalibrati ${ref.rec.autoCals} volte`);
}
