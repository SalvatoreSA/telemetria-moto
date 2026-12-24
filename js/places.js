// Città, paesi e passi per nome, sul telefono: il campo «Da dove» di Esplora risponde mentre si scrive e
// senza rete. I dati (data/strade/luoghi.json, 20.000 luoghi) si scaricano la prima volta che si tocca il campo.
import { decodeLine } from './polyline.js';
import { dist } from './track.js';
import { roadName } from './roads.js';
import { $t } from './i18n.js';

const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'`\-–./(),]+/g, ' ').replace(/\s+/g, ' ').trim();
let q = null;
export function loadPlaces() {
  return q ||= fetch('data/strade/luoghi.json').then(r => { if (!r.ok) throw new Error('luoghi ' + r.status); return r.json(); }).then(j => {
    const P = decodeLine(j.punti), names = j.nomi.split('\n'), [a, b, c] = j.gruppi;
    // k: 0 città, 1 cittadina, 2 paese, 3 passo di montagna
    return names.map((name, i) => ({ name, key: plain(name), k: i < a ? 0 : i < a + b ? 1 : i < a + b + c ? 2 : 3, lat: P[i][0] * 100, lon: P[i][1] * 100 }));
  }).catch(e => { q = null; throw e; });
}
// La cittadina più vicina: distingue i paesi con lo stesso nome («Castelnuovo, vicino a Modena»)
function town(list, p) {
  let b = null, bd = Infinity;
  for (const t of list) { if (t.k > 1) break; const d = dist(p.lat, p.lon, t.lat, t.lon) * (t.k ? 1.6 : 1); if (d < bd && t.name !== p.name) { bd = d; b = t; } }
  return b;
}
// Nome del luogo più vicino a un punto (posizione del telefono, mappa spostata a mano)
export async function placeAt(lat, lon) {
  const list = await loadPlaces(); let b = null, bd = 25000;
  for (const p of list) { if (Math.abs(p.lat - lat) > 0.25) continue; const d = dist(lat, lon, p.lat, p.lon) * [0.45, 0.7, 1, 1.1][p.k]; if (d < bd) { bd = d; b = p; } }
  return b?.name || null;
}
// Suggerimenti in ordine: [{ p: { name, sub, lat, lon } } | { r: strada }]. near: punto attorno a cui preferire
// gli omonimi. Conta come comincia la parola: «savio» trova Bagno di Savio, «avio» no. Un passo che comincia
// così vale quanto una città; una strada con quel paese a un capo viene dopo i paesi.
const PASS = /^(passo|colle|valico|forca|forcella|sella|bocca|col|croce|piano?)\s+(di|de|del|della|dello|delle|dei|degli|d|dell|la|il|san)?\s*/;
export async function suggest(text, roads, near = null, max = 7) {
  const t = plain(text); if (t.length < 2) return [];
  const list = await loadPlaces(), P = [], R = [];
  const rate = key => (key === t ? 0 : key.startsWith(t + ' ') ? 1 : key.startsWith(t) ? 2 : (' ' + key).includes(' ' + t) ? 3 : 9);
  for (const p of list) { const r = p.k < 3 ? rate(p.key) : Math.min(rate(p.key), rate(p.key.replace(PASS, ''))); if (r < 9) P.push([r * 1.5 + [0, 1.4, 2.8, 1.6][p.k] + (near ? Math.min(3, dist(near.lat, near.lon, p.lat, p.lon) / 150000) : 0), p]); }
  for (const r of roads) {
    const name = plain(roadName(r)), ref = r.ref && plain(r.ref).replace(/ /g, '') === t.replace(/ /g, '');
    const n = r.pass ? Math.min(rate(name), rate(name.replace(PASS, ''))) * 1.5 + 0.5 : rate(name) * 1.5 + 4;
    if (n < 12 || ref) R.push([(ref ? 0 : n) + (near ? Math.min(3, dist(near.lat, near.lon, r.lat, r.lon) / 300000) : 0) - r.pts / 200, r]);
  }
  P.sort((a, b) => a[0] - b[0]); R.sort((a, b) => a[0] - b[0]);
  const places = P.slice(0, 6).map(([s, p]) => { const c = town(list, p); return [s, { p: { name: p.name, sub: c && p.k ? $t`vicino a ${c.name}` : '', lat: p.lat, lon: p.lon } }]; });
  return [...places, ...R.slice(0, 4).map(([s, r]) => [s, { r }])].sort((a, b) => a[0] - b[0]).slice(0, max).map(x => x[1]);
}
