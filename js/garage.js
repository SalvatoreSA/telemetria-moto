// Scadenze del garage: conti puri, senza pagina (provati in test/track-tests.mjs).
const km = v => Math.round(v).toLocaleString('it-IT') + ' km';

// Quanto manca: chilometri e giorni, vince la scadenza più vicina. used: 0 appena fatto, 1 scaduto.
export function serviceState(s, bikeKm, now = new Date()) {
  const out = { used: 0, txt: [] };
  if (s.every_km) {
    const left = +s.last_km + s.every_km - bikeKm;
    out.used = Math.max(out.used, 1 - left / s.every_km);
    out.txt.push(left >= 0 ? `tra ${km(left)}` : `scaduta da ${km(-left)}`);
  }
  if (s.every_months) {
    // l'ultimo giorno del mese se quel giorno non c'è (31 gennaio + 1 mese = 28 febbraio)
    const [y, m, d] = String(s.last_on).split('-').map(Number), last = new Date(y, m + s.every_months, 0).getDate();
    const due = new Date(y, m - 1 + s.every_months, Math.min(d, last)), days = Math.round((due - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
    out.used = Math.max(out.used, 1 - days / (s.every_months * 30.44));
    out.txt.push(days < 0 ? `scaduta il ${due.toLocaleDateString('it-IT')}` : days < 45 ? (days === 0 ? 'oggi' : days === 1 ? 'domani' : `tra ${days} giorni`) : `entro ${due.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}`);
  }
  out.level = out.used >= 1 ? 'late' : out.used >= 0.9 ? 'soon' : 'ok';
  return out;
}
// Avvisi per la home: scadute o quasi, le più urgenti prima.
export function dueServices(garage) {
  return garage.flatMap(b => b.services.map(s => ({ bike: b, s, st: serviceState(s, +b.km) }))).filter(x => x.st.level !== 'ok').sort((a, b) => b.st.used - a.st.used);
}
