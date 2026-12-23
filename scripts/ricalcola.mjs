// Ricalcolo di un giro salvato dalla sua registrazione diagnostica, con il registratore attuale.
//   node scripts/ricalcola.mjs diag.json.gz [--sql uscita.sql] [--senza-copia] [--di-fiducia]
// Rigioca la registrazione (test/replay.mjs), confronta i valori nuovi con quelli sul server e,
// con --sql, scrive l'SQL che: 1) copia traccia e riga attuali in ride_tracks_backup,
// 2) aggiorna i riepiloghi in rides (massimi, curve, voto, traccia leggera della mappa) e fa ricercare le strade belle
//    alla prossima apertura, 3) sostituisce la traccia in ride_tracks.
// --senza-copia salta il punto 1 (per rifare un ricalcolo già fatto: la copia buona è quella di prima).
// Il file lo scrive il telefono di chiunque sia iscritto: niente di ciò che contiene finisce nell'SQL senza controllo, e
// l'SQL si scrive solo se l'ha mandato il proprietario del giro. --di-fiducia: il file l'ha dato lui a mano.
// L'SQL è lungo: si applica con il comando "SQL molto lungo" di docs/OPERAZIONI.md.
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';
import { readDiag, replay } from '../test/replay.mjs';
import { encode, decode, stats, curves } from '../js/track.js';
import { rideSummary } from '../js/sketch.js';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--sql');
if (!file) { console.log('uso: node scripts/ricalcola.mjs diag.json.gz [--sql uscita.sql]'); process.exit(1); }
const data = readDiag(file), meta = data.meta;
if (!meta.rideId) { console.log('La registrazione non è collegata a un giro salvato (meta.rideId mancante).'); process.exit(1); }
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
if (!ID.test(meta.rideId)) { console.log('Il codice del giro scritto nella registrazione non è valido: file rotto o manomesso.'); process.exit(1); }
if (meta.resumed) console.log('Attenzione: registrazione ripresa dopo un\'interruzione, controllare a mano.');

const res = replay(data);
// i campioni del ripasso partono da meta.startedAt; il giro salvato da meta.rideT0 (pochi ms dopo)

const q = s => JSON.parse(execFileSync(new URL('./sql.sh', import.meta.url).pathname, ['-c', s]).toString().split('\nHTTP')[0]);
const [old] = q(`select * from public.rides where id = '${meta.rideId}'`);
if (!old) { console.log(`Giro ${meta.rideId} non trovato sul server.`); process.exit(1); }
// dalla v38 i minuti fermi in testa e in coda si tagliano al salvataggio: si tiene lo stesso tratto
const r0 = meta.rideT0 ?? meta.startedAt, cut = Date.parse(old.started_at) - r0;
const t0 = cut > 1000 ? r0 + cut : r0, sh = meta.startedAt - t0, dur = Date.parse(old.ended_at) - t0;
const samples = res.samples.map(p => ({ ...p, t: p.t + sh })).filter(p => p.t >= 0 && p.t <= dur + 1000);
const track = encode(samples, t0, res.quality);
const skip = q(`select data->'skip' as s from public.ride_tracks where ride_id = '${meta.rideId}'`)[0]?.s;
if (skip) track.skip = skip;     // pieghe tolte a mano dal proprietario: restano tolte
const st = { ...stats(decode(track)), ...rideSummary(decode(track)) }; delete st.cum;
const cols = Object.keys(st);
console.log(`Giro ${meta.rideId} «${old.title}» · ${old.started_at}`);
for (const k of cols) if (k !== 'sketch' && String(old[k]) !== String(st[k])) console.log(`  ${k}: ${old[k]} → ${st[k]}`);
const cv = curves(decode(track));
console.log(`  curve: ${cv.length}; le 5 più piegate: ${[...cv].sort((a, b) => b.lean - a.lean).slice(0, 5).map(c => `${c.dir > 0 ? 'dx' : 'sx'} ${c.lean.toFixed(1)}°`).join(', ')}`);
const lg = res.quality.gps.lag, lk = res.quality.leak;
console.log(`  ritardo GPS ${lg.lag} s (${lg.from}) · quota d'imbardata ${lk?.used ?? '–'}${lk?.first ? ` (residuo senza correzione ${lk.first.s} ± ${lk.first.se}${lk.failed ? ', punto fisso non trovato' : lk.steps ? `, ${lk.steps} passi` : ', non netto'})` : ''}`);

const si = args.indexOf('--sql'), up = basename(file).match(/^diag-([0-9a-f-]{36})\.json/)?.[1];
const sent = up && ID.test(up) ? q(`select user_id from public.diag_uploads where id = '${up}'`)[0]?.user_id : null;
if (sent !== old.owner_id) console.log(sent ? 'ATTENZIONE: la registrazione l\'ha mandata un altro, non il proprietario del giro.' : 'Non risulta chi ha mandato questo file.');
if (si >= 0 && sent !== old.owner_id && !args.includes('--di-fiducia')) { console.log('SQL non scritto.'); process.exit(1); }
if (si >= 0) {
  const lit = v => v == null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
  const id = `'${meta.rideId}'`, reason = lit(`ricalcolo con la fase 1 (qualità dei dati, ritardo GPS, gallerie, imbardata nel rollio) dalla diagnostica ${meta.id}`);
  const end = new Date(t0 + (samples.length ? samples[samples.length - 1].t : 0)).toISOString();
  const backup = args.includes('--senza-copia') ? '' : `insert into public.ride_tracks_backup (ride_id, data, ride, reason)
  select t.ride_id, t.data, to_jsonb(r), ${reason} from public.ride_tracks t join public.rides r on r.id = t.ride_id where t.ride_id = ${id};
`;
  const sql = `begin;
${backup}update public.rides set ${cols.map(k => `${k} = ${lit(st[k])}`).join(', ')}, ended_at = '${end}', roads_v = null where id = ${id};
update public.ride_tracks set data = ${lit(JSON.stringify(track))}::jsonb where ride_id = ${id};
commit;
`;
  writeFileSync(args[si + 1], sql);
  console.log(`SQL: ${args[si + 1]} (${Math.round(sql.length / 1024)} KB)`);
}
