// Accesso a Supabase: login, giri, gruppi, posizione live, notifiche.
import { SUPABASE_URL, SUPABASE_KEY, LOGIN_DOMAIN, VAPID_PUBLIC_KEY } from './config.js';
import { encode, decode, stats } from './track.js';
import { rideSummary } from './sketch.js';
import { idb } from './idb.js';

export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'piega_auth' },
});

export const me = { id: null, profile: null, hasCode: null };

const ERR = {
  'Invalid login credentials': 'Nome utente o password sbagliati.',
  'User already registered': 'Questo nome utente è già preso.',
  'Database error saving new user': 'Nome utente non valido o già preso.',
  'duplicate key value violates unique constraint "profiles_username_key"': 'Questo nome utente è già preso.',
  invalid_code: 'Codice non valido.',
  invite_not_found: 'Invito non più valido.',
  not_group_member: 'Non fai parte di questo gruppo.',
  photos_left: 'Qualche foto non si è cancellata: riprova tra poco.',
  last_admin: 'Sei l\'unico che entra nel backoffice: prima fai entrare qualcun altro.',
};
// la richiesta non è proprio partita: manca la rete («Load failed» è come lo dice Safari)
export const noNet = e => /Failed to fetch|NetworkError|network|Load failed|offline|timed out|hostname/i.test((e && e.message) || String(e));
export function errText(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e);
  for (const k in ERR) if (m.includes(k)) return ERR[k];
  if (noNet(e)) return 'Connessione assente: riprova quando hai rete.';
  if (/Password should be/i.test(m)) return 'La password deve avere almeno 6 caratteri.';
  // un errore del codice, non del server: chi usa l'app deve sapere che non dipende da lui, e le prove devono accorgersene
  if (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError) { console.error(e); return `Errore dell'app, non tuo. Se torna, segnalalo: ${m.slice(0, 140)}`; }
  // una risposta del server che non conosciamo è in inglese: si dice cosa fare, e il testo resta per chi la segnala (i nostri errori non hanno codice)
  if (e && (e.code || e.status || e.statusCode || e.context)) { console.warn(e); return `Il server non ha accettato la richiesta: riprova. Se torna, segnalalo: ${m.slice(0, 140)}`; }
  return m;
}
const chk = ({ data, error }) => { if (error) throw error; return data; };

// ------------------------------------------------------------ letture in cache
// Le schermate si disegnano subito con gli ultimi dati noti (anche dopo aver riaperto l'app) e
// intanto si chiedono quelli nuovi: se sono diversi, chi ha disegnato la pagina viene avvisato
// (onFresh) e la ridisegna. Ogni modifica fatta dall'app svuota la cache, così dopo un cambiamento
// si aspettano i dati veri (al massimo SLOW_MS) invece di mostrare per un attimo quelli vecchi.
const memo = new Map();          // chiave → { d: dati, s: firma, at: quando sono arrivati }
const aside = new Map();         // le copie di prima dell'ultimo cambiamento: si usano solo se la rete non risponde
const FRESH_MS = 5000;           // appena arrivati: non si richiedono di nuovo
const SLOW_MS = 5000;            // la rete può esserci e non rispondere: oltre questo si va avanti con quello che c'è
const tardy = new Map();         // chiave → firma della copia usata perché la risposta, ancora in viaggio, tardava
const STORE = 'piega_cache', ME = 'piega_me';
const flying = new Map();        // letture in corso: chi chiede la stessa cosa aspetta la stessa risposta
let gen = 0, reads = null, freshCb = null, saveT = null;
export function trackReads(set) { reads = set; }
export function onFresh(fn) { freshCb = fn; }
function saveNow() {
  if (!saveT) return; clearTimeout(saveT); saveT = null;
  const pack = m => Object.fromEntries([...m].filter(([, c]) => c.keep).map(([k, c]) => [k, c.d]));
  try { localStorage.setItem(STORE, JSON.stringify({ memo: pack(memo), aside: pack(aside) })); } catch {}
}
function saveSoon() { clearTimeout(saveT); saveT = setTimeout(saveNow, 800); }
// app chiusa o messa da parte prima che si scriva: si scrive adesso
addEventListener('pagehide', saveNow); document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
// Aspetta p al massimo SLOW_MS, poi alt
const patient = (p, alt, late) => { let t; const q = new Promise(w => { t = setTimeout(() => { late(); w(alt); }, SLOW_MS); }); return Promise.race([p.finally(() => clearTimeout(t)), q]); };
// Una lettura di contorno (fra quelle con la memoria: ridisegnando si trova già lì): la pagina si apre anche se manca o tarda, con alt al
// suo posto; se poi arriva, si ridisegna.
let soonN = 0;
export function soon(p, alt) {
  const k = 'tardi' + ++soonN; reads?.add(k); let late = false;
  p.then(() => { if (late && me.id && freshCb) freshCb(k); }, () => {});
  return patient(p, alt, () => { late = true; }).catch(() => alt);
}
try {
  const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
  // fino alla v43 c'era un elenco solo
  for (const [m, o] of [[memo, saved.memo || saved], [aside, saved.aside || {}]]) for (const k in o) m.set(k, { d: o[k], s: JSON.stringify(o[k]), at: 0, keep: true });
} catch {}
// Qualcosa è cambiato: si ricomincia dai dati del server. Le copie di prima restano da parte per quando la rete non risponde:
// senza, chi salvava un giro dove non prende non trovava più nemmeno quelli vecchi.
export function changed() { gen++; for (const [k, c] of memo) if (c.keep) aside.set(k, c); memo.clear(); saveSoon(); }
// Uscita o cambio di account: via anche quanto salvato sul telefono.
export function forget() {
  gen++; memo.clear(); aside.clear(); clearTimeout(saveT); saveT = null;
  // piega_esplora: il punto da cui si cercano le strade, spesso casa propria
  try { for (const k of [STORE, ME, 'piega_esplora']) localStorage.removeItem(k); } catch {}
  return dropRides();
}
// late: fn può rispondere subito con una copia e dare la risposta vera dopo (ultimo argomento): se è diversa la pagina si ridisegna.
function cached(name, fn, { keep = true, max = 0, sig = JSON.stringify, late = false } = {}) {
  return (...args) => {
    if (!me.id) return fn(...args);
    const k = `${me.id}|${name}|${JSON.stringify(args)}`;
    if (reads) reads.add(k);
    const c = memo.get(k);
    if (c && Date.now() - c.at < FRESH_MS) return Promise.resolve(c.d);
    const g = gen, f = flying.get(k);
    const put = d => {
      // nel frattempo l'app ha cambiato qualcosa: questa risposta può essere già vecchia
      if (g !== gen) return d;
      const s = sig(d), was = memo.get(k) || c, shown = was ? was.s : tardy.get(k) ?? s;
      memo.delete(k); aside.delete(k); memo.set(k, { d, s, at: Date.now(), keep, name });
      if (max) { const mine = [...memo].filter(([, e]) => e.name === name); for (const [kk] of mine.slice(0, -max)) memo.delete(kk); }
      if (keep) saveSoon();
      if (shown !== s && freshCb) freshCb(k);
      return d;
    };
    const spare = e => { const o = aside.get(k); if (o && noNet(e)) return o.d; throw e; };
    const p = f && f.g === g ? f.p : (late ? fn(...args, put) : fn(...args)).then(put, spare).finally(() => { tardy.delete(k); if (flying.get(k)?.p === p) flying.delete(k); });
    if (p !== f?.p) flying.set(k, { g, p });
    if (!c) { const o = aside.get(k); return o ? patient(p, o.d, () => tardy.set(k, o.s)) : p; }
    p.catch(() => {});
    return Promise.resolve(c.d);
  };
}

const emailOf = u => `${u.trim().toLowerCase()}@${LOGIN_DOMAIN}`;
export const USERNAME_RX = /^[A-Za-z0-9_.-]{3,24}$/;

export async function signUp(username, password, displayName) {
  if (!USERNAME_RX.test(username)) throw new Error('Nome utente: da 3 a 24 caratteri tra lettere, numeri, punto, trattino e trattino basso.');
  forget();
  const { data: taken } = await sb.rpc('username_taken', { u: username }).then(r => r, () => ({ data: false }));
  if (taken) throw new Error('Questo nome utente è già preso.');
  chk(await sb.auth.signUp({ email: emailOf(username), password,
    options: { data: { username: username.trim(), display_name: (displayName || username).trim() } } }));
  await loadMe();
}
export async function signIn(username, password) {
  forget();
  chk(await sb.auth.signInWithPassword({ email: emailOf(username), password }));
  await loadMe();
}
export async function signOut() {
  // le notifiche di questo account non devono più arrivare su questo telefono
  await unsubscribePush().catch(() => {});
  me.id = null; me.profile = null; me.hasCode = null;
  await forget();
  // solo da qui, come dice la domanda; e così la sessione se ne va dal telefono anche se la rete manca
  await sb.auth.signOut({ scope: 'local' }).catch(() => {});
}
export async function loadMe() {
  const { data } = await sb.auth.getSession();
  const u = data.session?.user;
  if ((u ? u.id : null) !== me.id) me.hasCode = null;
  me.id = u ? u.id : null;
  if (!u) { me.profile = null; return me; }
  // il profilo salvato sul telefono basta per disegnare subito; quello del server arriva dopo
  let saved = null;
  try { const j = JSON.parse(localStorage.getItem(ME) || 'null'); if (j && j.id === u.id) saved = j.profile; } catch {}
  const q = sb.from('profiles').select('*').eq('id', u.id).maybeSingle().then(r => {
    if (r.data && me.id === u.id) { me.profile = r.data; saveProfile(); }
    return r.data;
  });
  if (saved) { me.profile = saved; q.catch(() => {}); }
  else me.profile = await q.catch(() => null);
  return me;
}
function saveProfile() { try { localStorage.setItem(ME, JSON.stringify({ id: me.id, profile: me.profile })); } catch {} }
export async function updateProfile(display_name) {
  chk(await sb.from('profiles').update({ display_name }).eq('id', me.id));
  me.profile.display_name = display_name;
  saveProfile(); changed();
}
export async function changePassword(password) { chk(await sb.auth.updateUser({ password })); }

// ------------------------------------------------------------ i propri dati: portarseli via, cancellarsi
// un elenco che il server dà a pezzi, tutto intero
const whole = async (n, get) => { const out = []; for (;;) { const l = chk(await get(out.length)); out.push(...l); if (l.length < n) return out; } };
// Tutto ciò che è proprio in un file: giri con la traccia (il formato è in js/track.js), moto con le scadenze, giudizi.
export async function exportMine(onProgress) {
  const [rides, bikes, reviews] = await Promise.all([
    whole(1000, i => sb.from('rides').select('*').eq('owner_id', me.id).order('started_at').order('id').range(i, i + 999)),
    sb.from('bikes').select('*, bike_services(*)').eq('owner_id', me.id).then(chk), sb.from('road_reviews').select('*').eq('user_id', me.id).then(chk)]), out = [];
  for (const { sketch, ...r } of rides) {
    out.push({ ...r, traccia: chk(await sb.from('ride_tracks').select('data').eq('ride_id', r.id).maybeSingle())?.data || null });
    onProgress?.(out.length / rides.length);
  }
  return new Blob([JSON.stringify({ app: 'Piega', creato: new Date().toISOString(), profilo: me.profile, moto: bikes, strade: reviews, giri: out })], { type: 'application/json' });
}
// Si richiede la password (ferma un tocco di troppo e gli scherzi; chi è già dentro può comunque cambiarla, vedi
// docs/DECISIONI.md), poi si tolgono i file delle foto, che il database non può cancellare da sé, poi tutto il resto in
// un colpo solo, e infine ciò che è sul telefono.
export async function deleteAccount(password) {
  const { data: { session } } = await sb.auth.getSession(), box = sb.storage.from('foto'), id = me.id;
  chk(await sb.auth.signInWithPassword({ email: session.user.email, password }));
  chk(await sb.rpc('delete_my_account', { prova: true }));              // se verrebbe rifiutato, meglio saperlo con le foto ancora lì
  const all = async dir => (await whole(100, i => box.list(dir, { limit: 100, offset: i }))).map(f => `${dir}/${f.name}`);
  for (const dir of await all(id)) { const files = await all(dir); if (files.length) chk(await box.remove(files)); }
  chk(await sb.rpc('delete_my_account'));
  for (const p of await idb.allPending().catch(() => [])) if (!p.owner || p.owner === id) await idb.delPending(p.id).catch(() => {});
  for (const d of await idb.allDiagMeta().catch(() => [])) if (!d.owner || d.owner === id) await idb.delDiag(d.id).catch(() => {});
  const rec = await idb.getMeta('rec').catch(() => null);
  if (rec && (!rec.owner || rec.owner === id)) { await idb.clearChunks().catch(() => {}); await idb.delMeta('rec').catch(() => {}); }
  await signOut();
  // preferenze e riquadri di mappa: dicono dove si è stati
  for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (k.startsWith('piega')) s.removeItem(k);
  for (const k of await window.caches?.keys().catch(() => []) || []) if (k.startsWith('piega-tiles')) await caches.delete(k);
}

// ------------------------------------------------------------ recupero password (senza email)
async function fnError(error) {
  try { return (await error.context.json()).error || ''; } catch { return ''; }
}
// Nuovo codice personale: il server lo mostra una volta sola, quello vecchio smette di valere.
export async function createRecoveryCode() {
  const { data, error } = await sb.functions.invoke('account-recovery', { body: { action: 'create' } });
  if (error || !data?.code) throw new Error('Non è stato possibile creare il codice: riprova quando hai rete.');
  me.hasCode = true;
  changed();
  return data.code;
}
const hasCodeQ = cached('hasCode', async () => { const { data, error } = await sb.rpc('has_recovery_code'); if (error) throw error; return !!data; });
export async function hasRecoveryCode() {
  if (me.hasCode != null) return me.hasCode;
  try { return await hasCodeQ(); } catch { return true; }  // nel dubbio (rete assente) non si mostra l'avviso
}
export async function recoverAccount(username, code, password) {
  const { error } = await sb.functions.invoke('account-recovery', { body: { action: 'reset', username: username.trim(), code, password } });
  if (!error) return;
  const k = await fnError(error);
  throw new Error(k === 'locked' ? 'Troppi tentativi sbagliati: per questo account riprova tra un\'ora.'
    : k === 'weak_password' ? 'La password deve avere almeno 6 caratteri.'
    : k === 'invalid' ? 'Nome utente o codice sbagliati.'
    : 'Servizio non raggiungibile: riprova quando hai rete.');
}
export async function setAllowReset(gid, allow) {
  const rows = chk(await sb.from('group_members').update({ allow_reset: allow }).eq('group_id', gid).eq('user_id', me.id).select('allow_reset'));
  changed();
  if (!rows.length) throw new Error('Non fai più parte di questo gruppo.');
}

// ------------------------------------------------------------ giri
const RIDE_LIST = 'id, owner_id, group_id, session_id, bike_id, title, place, visibility, link_shared, started_at, duration_s, moving_s, distance_m, max_speed, avg_speed, max_lean_left, max_lean_right, max_g_lat, max_g_brake, max_g_accel, start_lat, start_lon, min_lat, max_lat, min_lon, max_lon, curves, score, lean_typ, profiles!rides_owner_id_fkey(display_name), groups(name)';

export const myRides = cached('myRides', async () =>
  chk(await sb.from('rides').select(RIDE_LIST).eq('owner_id', me.id).order('started_at', { ascending: false }).limit(200)));
export const sharedWithMe = cached('sharedWithMe', async () => {
  const ids = chk(await sb.from('ride_shares').select('ride_id').eq('user_id', me.id)).map(r => r.ride_id);
  if (!ids.length) return [];
  return chk(await sb.from('rides').select(RIDE_LIST).in('id', ids).order('started_at', { ascending: false }));
});
export const groupRides = cached('groupRides', async gid =>
  chk(await sb.from('rides').select(RIDE_LIST).eq('group_id', gid).order('started_at', { ascending: false }).limit(200)), { keep: false, max: 6 });
export const sessionRides = cached('sessionRides', async sid =>
  chk(await sb.from('rides').select(RIDE_LIST).eq('session_id', sid).order('started_at')), { keep: false, max: 3 });
// Gli ultimi KEPT giri aperti restano interi nell'archivio del telefono: in montagna la rete spesso manca. Si usano
// solo se la rete non c'è o non risponde entro SLOW_MS; via all'uscita dall'account e quando il giro non è più visibile.
const KEPT = 12;
let keptQ = Promise.resolve();
const keptJob = fn => (keptQ = keptQ.then(fn).catch(() => {}));
const keptRide = async id => { const k = await idb.getMeta('ride:' + id).catch(() => null); return k && k.owner === me.id ? { ride: k.ride, track: k.track } : null; };
const keepRide = d => { const owner = me.id, id = d.ride.id; return keptJob(async () => {
  if (me.id !== owner) return;
  await idb.setMeta('ride:' + id, { owner, ride: d.ride, track: d.track });
  const ids = [id, ...((await idb.getMeta('rides')) || []).filter(x => x !== id)];
  for (const x of ids.splice(KEPT)) await idb.delMeta('ride:' + x);
  await idb.setMeta('rides', ids);
}); };
const dropRide = id => keptJob(async () => { await idb.delMeta('ride:' + id); await idb.setMeta('rides', ((await idb.getMeta('rides')) || []).filter(x => x !== id)); });
const dropRides = () => keptJob(async () => { for (const x of (await idb.getMeta('rides')) || []) await idb.delMeta('ride:' + x); for (const k of ['rides', 'ghosts', 'route']) await idb.delMeta(k); });      // (il percorso scelto può partire da casa)
// Giro e traccia insieme (una attesa di rete invece di due). In memoria restano gli ultimi max: per ridisegnare conta
// solo la riga del giro.
const rideReader = (name, max, store) => cached(name, async (id, put) => {
  const ask = async () => {
    const [r, t] = await Promise.all([
      sb.from('rides').select('*, bike_look, profiles!rides_owner_id_fkey(display_name), groups(name)').eq('id', id).maybeSingle(),
      sb.from('ride_tracks').select('data').eq('ride_id', id).maybeSingle(),
    ]);
    const ride = chk(r);
    if (!ride) { dropRide(id); return null; }
    const got = { ride, track: chk(t)?.data || null };
    if (store && me.id && got.track) keepRide(got);
    return got;
  };
  const kept = me.id ? await keptRide(id) : null, net = ask();
  if (!kept) return net;
  let slow = false;
  net.then(d => { if (slow) put(d); }, () => {});
  return patient(net, kept, () => { slow = true; }).catch(e => { if (noNet(e)) return kept; throw e; });
}, { keep: false, max, late: true, sig: d => JSON.stringify(d && d.ride) });
export const getRide = rideReader('getRide', 3, true);
// Per le letture in serie (diario, replay di un'uscita): non prendono il posto dei giri aperti di recente nell'archivio.
export const readRide = rideReader('readRide', 8, false);
// Giri per il fantasma, tenuti anche sul telefono (in moto la rete può mancare): quelli chiesti si
// scaricano se non ci sono o se il giro è cambiato (ricalcolo), poi restano gli ultimi GHOST_KEEP.
const GHOST_KEEP = 8;
const ghostSig = r => [r.distance_m, r.max_lean_left, r.max_lean_right, r.max_speed].join('|');
let ghostQ = Promise.resolve();
export function ghostTracks(rides) {
  const job = ghostQ.then(async () => {
    const uid = me.id, saved = await idb.getMeta('ghosts').catch(() => null);
    const have = saved && saved.owner === uid ? saved.list : [];
    const out = [];
    let news = false;
    for (const r of rides) {
      const h = have.find(x => x.id === r.id);
      if (h && h.sig === ghostSig(r)) { out.push(h); continue; }
      try {
        const t = chk(await sb.from('ride_tracks').select('data').eq('ride_id', r.id).maybeSingle())?.data;
        if (t) { out.push({ id: r.id, title: r.title, started_at: r.started_at, sig: ghostSig(r), track: t }); news = true; }
      } catch { if (h) out.push(h); }
    }
    if (news && me.id === uid) await idb.setMeta('ghosts', { owner: uid, list: [...out, ...have.filter(h => !out.some(o => o.id === h.id))].slice(0, GHOST_KEEP) }).catch(() => {});
    return out;
  });
  ghostQ = job.catch(() => {});
  return job;
}
export async function getSharedRide(token) {
  const r = chk(await sb.rpc('get_shared_ride', { token }));
  if (!r || !r.length) return null;
  return { ride: { ...r[0].ride, profiles: { display_name: r[0].owner_name } }, track: r[0].track };
}
export async function updateRide(id, patch) { chk(await sb.from('rides').update(patch).eq('id', id)); changed(); }
// Il codice del link: letto quando serve, perché cambia ogni volta che il giro smette di essere raggiungibile dal link
export async function rideLink(id) { return chk(await sb.from('rides').select('share_token, link_shared').eq('id', id).single()); }
// Piega sbagliata in un tratto: si segna nella traccia (skip, tempi in ms; i dati restano e si può
// tornare indietro) e si rifanno i massimi del giro. span = [da, a]; senza, si rimette tutto. La traccia si rilegge: quella
// a schermo può essere la copia tenuta sul telefono, e riscrivendola si perderebbero le correzioni fatte dopo.
export async function skipLean(id, span) {
  const { data: track } = chk(await sb.from('ride_tracks').select('data').eq('ride_id', id).single()), { skip = [], ...rest } = track;
  const data = span ? { ...rest, skip: [...skip, span] } : rest;
  const samples = decode(data), st = stats(samples); delete st.cum;
  chk(await sb.from('ride_tracks').update({ data }).eq('ride_id', id));
  // roads_v a zero: anche la piega sulle strade belle si ricalcola alla prossima apertura
  chk(await sb.from('rides').update({ ...st, ...rideSummary(samples), roads_v: null }).eq('id', id));
  changed();
}
// Ciò che manca nella riga di un proprio giro (giri di prima del 23/12/2026): traccia leggera, curve, voto.
export async function fillSummary(id, samples) {
  const sum = rideSummary(samples);
  chk(await sb.from('rides').update(sum).eq('id', id));
  changed();
  return sum;
}
// Tutti i propri giri con la traccia leggera (non in localStorage: pesano)
export const mySketches = cached('mySketches', async () =>
  chk(await sb.from('rides').select('id, title, place, started_at, distance_m, duration_s, moving_s, max_lean_left, max_lean_right, curves, score, lean_typ, bike_id, roads_v, sketch').eq('owner_id', me.id).order('started_at', { ascending: false }).limit(1000)),
  { keep: false, max: 1, sig: d => String(d.length) + (d[0]?.id || '') + d.filter(r => r.sketch).length + '|' + d.filter(r => r.roads_v).length });
// prima i file delle foto (dopo, senza la riga del giro, nessuno saprebbe più di chi sono)
export async function deleteRide(id) {
  const ph = chk(await sb.from('ride_photos').select('path').eq('ride_id', id).eq('owner_id', me.id));
  if (ph.length) { const { error } = await sb.storage.from('foto').remove(ph.map(p => p.path)); if (error) throw error; }
  chk(await sb.from('rides').delete().eq('id', id)); dropRide(id); changed();
}
export async function rideShares(id) {
  return chk(await sb.from('ride_shares').select('user_id, profiles(username, display_name)').eq('ride_id', id));
}
export async function shareRideWith(id, username) {
  const p = await findUser(username);
  if (!p) throw new Error('Nessun utente con questo nome.');
  if (p.id === me.id) throw new Error('È già tuo.');
  const { error } = await sb.from('ride_shares').insert({ ride_id: id, user_id: p.id });
  if (error && !String(error.message).includes('duplicate')) throw error;
  changed();
  sb.functions.invoke('notify', { body: { kind: 'share', id, users: [p.id] } }).catch(() => {});
  return p;
}
export async function unshareRide(id, uid) { chk(await sb.from('ride_shares').delete().eq('ride_id', id).eq('user_id', uid)); changed(); }
export async function searchPublic(params) { return chk(await sb.rpc('search_public_rides', params)); }

// Salvataggio: prima in locale, poi su Supabase (riprova da solo se manca la rete).
export async function saveRide({ id, t0, samples, title, visibility, group_id, session_id, quality, bike_id }) {
  // i conti si fanno sulla traccia come si salva (arrotondata): così elenco, pagina del giro e riepilogo dicono lo stesso numero di curve
  const track = encode(samples, t0, quality || null), saved = decode(track), st = stats(saved);
  delete st.cum;
  const ride = {
    id, title: title || 'Giro', visibility: visibility || 'private',
    group_id: group_id || null, session_id: session_id || null, bike_id: bike_id || null,
    started_at: new Date(t0).toISOString(),
    ended_at: new Date(t0 + (samples.length ? samples[samples.length - 1].t : 0)).toISOString(),
    ...st, ...rideSummary(saved),
  };
  // owner: sullo stesso telefono può poi accedere un altro account, che non deve caricarlo come suo
  await idb.putPending({ id, owner: me.id, ride, track });
  uploadPending();
  return ride;
}
// Giri in attesa di caricamento dell'account attuale.
export async function myPending() {
  if (reads) reads.add('pending');                      // finito il caricamento, la pagina che li mostra si ridisegna
  return (await idb.allPending()).filter(p => !p.owner || p.owner === me.id);
}
// I giri ancora sul telefono stanno in elenco come gli altri: chi salva dove non prende deve poterli riguardare.
export function withPending(list, pending) {
  const got = new Set(list.map(r => r.id)), mine = pending.filter(p => !got.has(p.id)).map(p => ({ ...p.ride, id: p.id, pending: true }));
  return mine.length ? [...mine, ...list].sort((a, b) => new Date(b.started_at) - new Date(a.started_at)) : list;
}
// Cerca un posto per nome (un solo invio alla volta, quando si preme Cerca: lo chiede Nominatim)
export async function findPlace(q) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=it,sm,va,fr,ch,at,si&accept-language=it&addressdetails=1&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('La ricerca dei posti non risponde: riprova tra poco.');
  const seen = new Set();
  return (await r.json()).map(j => {
    const a = j.address || {}, name = j.name || a.village || a.town || a.city || String(j.display_name).split(',')[0];
    return { name, sub: [a.county || a.province, a.state].filter(v => v && v !== name).join(', '), lat: +j.lat, lon: +j.lon };
  }).filter(p => { const k = p.name + '|' + p.sub; return !seen.has(k) && seen.add(k); });
}
// il paese di partenza: per saperlo basta un punto arrotondato a un centinaio di metri, non il cancello di casa
async function placeName(lat, lon) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=${(+lat).toFixed(3)}&lon=${(+lon).toFixed(3)}&accept-language=it`, { signal: AbortSignal.timeout(5000) });
    const j = await r.json(), a = j.address || {};
    return [a.village || a.town || a.city || a.municipality || a.county, a.state].filter(Boolean).join(', ') || null;
  } catch { return null; }
}
let uploading = null;
export function uploadPending() {
  if (uploading) return uploading;
  uploading = (async () => {
    if (!me.id) return 0;
    const sent = [];
    // uno per volta, rileggendo ogni volta l'elenco: un giro salvato mentre un altro sta partendo parte subito dopo
    const tried = new Set(), next = async () => (await myPending()).find(p => !tried.has(p.id));
    for (let p; (p = await next());) {
      tried.add(p.id);
      try {
        if (!p.ride.place && p.ride.start_lat != null) {
          p.ride.place = await placeName(p.ride.start_lat, p.ride.start_lon);
          await idb.putPending(p);
        }
        let { error } = await sb.from('rides').upsert({ ...p.ride, owner_id: me.id });
        if (error && p.ride.group_id && (error.code === '23503' || /not_group_member|session_group_mismatch/.test(error.message || ''))) {
          // gruppo lasciato o eliminato (o uscita eliminata) prima del caricamento:
          // il giro resta personale invece di restare in attesa per sempre
          p.ride.group_id = null; p.ride.session_id = null;
          await idb.putPending(p);
          ({ error } = await sb.from('rides').upsert({ ...p.ride, owner_id: me.id }));
        }
        if (error && p.ride.bike_id && error.code === '23503') {   // moto eliminata nel frattempo
          p.ride.bike_id = null; await idb.putPending(p);
          ({ error } = await sb.from('rides').upsert({ ...p.ride, owner_id: me.id }));
        }
        if (error) throw error;
        const { error: e2 } = await sb.from('ride_tracks').upsert({ ride_id: p.id, data: p.track });
        if (e2) throw e2;
        // da qui non è più fra quelli in attesa: resta fra gli ultimi aperti, per chi perde la rete subito dopo
        await keepRide({ ride: { ...p.ride, owner_id: me.id, profiles: { display_name: me.profile?.display_name } }, track: p.track });
        await idb.delPending(p.id); sent.push(p);
      } catch (e) { console.warn('upload', e); }
    }
    if (sent.length) {
      changed();
      // e nell'elenco di riserva, che è di prima che partisse
      const k = `${me.id}|myRides|[]`, l = aside.get(k); if (l) aside.set(k, { ...l, d: withPending(l.d, sent).map(({ pending, ...r }) => r) });
      if (freshCb) freshCb('pending');
    }
    return sent.length;
  })().finally(() => { uploading = null; });
  return uploading;
}
window.addEventListener('online', () => uploadPending());

// ------------------------------------------------------------ foto lungo il giro (contenitore privato «foto»)
// Indirizzi firmati, validi un'ora: chi non può vedere il giro non apre nemmeno le foto.
export async function signPhotos(rows) {
  if (!rows?.length) return [];
  const { data } = await sb.storage.from('foto').createSignedUrls(rows.map(r => r.path), 3600), by = new Map((data || []).map(d => [d.path, d.signedUrl]));
  return rows.map(r => ({ ...r, url: by.get(r.path) || null })).filter(r => r.url);
}
export const ridePhotos = async id => signPhotos(chk(await sb.from('ride_photos').select('id, ride_id, path, t_ms, lat, lon, w, h').eq('ride_id', id).order('t_ms')));
const photoRow = (p, at) => ({ ride_id: p.ride_id, path: p.path, w: p.w, h: p.h, t_ms: at.t, lat: at.la, lon: at.lo });
export async function addPhoto(ride_id, { blob, w, h }, at) {
  const path = `${me.id}/${ride_id}/${crypto.randomUUID()}.jpg`, up = await sb.storage.from('foto').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (up.error) throw up.error;
  try { chk(await sb.from('ride_photos').insert(photoRow({ ride_id, path, w, h }, at))); } catch (e) { await sb.storage.from('foto').remove([path]).catch(() => {}); throw e; }
}
export async function deletePhoto(p) {
  const { error } = await sb.storage.from('foto').remove([p.path]); if (error) throw error;
  chk(await sb.from('ride_photos').delete().eq('id', p.id));
}
// Spostata in un altro punto del giro
export async function movePhoto(p, at) { chk(await sb.from('ride_photos').update({ t_ms: at.t, lat: at.la, lon: at.lo }).eq('id', p.id)); }

// ------------------------------------------------------------ strade belle (catalogo in js/roads.js)
// Numeri delle strade: chi ci è passato (giri pubblici), giudizi, i propri passaggi. Al massimo 100 per volta.
export const roadsInfo = cached('roadsInfo', async ids => (ids.length ? chk(await sb.rpc('roads_info', { ids: ids.slice(0, 100) })) : []), { keep: false, max: 12 });
export async function roadInfo(id) { return (me.id ? await roadsInfo([id]) : chk(await sb.rpc('roads_info', { ids: [id] })))[0] || null; }
// Ogni passaggio su una strada bella: { road_id, ride_id, curves, lean, lean_max, score, at }
export const myRoadRides = cached('myRoadRides', async () =>
  chk(await sb.from('road_rides').select('road_id, ride_id, curves, lean, lean_max, score, rides!inner(owner_id, started_at)').eq('rides.owner_id', me.id).limit(5000))
    .map(({ rides, ...r }) => ({ ...r, at: rides.started_at })));
// Le strade fatte da me, tutti i passaggi insieme: { id: { n, lean, lean_max, score, last } }
export function sumRoads(rows) {
  const out = {};
  for (const r of rows) {
    const o = out[r.road_id] ||= { n: 0, lean: 0, lean_max: 0, score: null, last: '', first: r.at };
    o.n++; o.lean = Math.max(o.lean, +r.lean); o.lean_max = Math.max(o.lean_max, +r.lean_max);
    if (r.score != null) o.score = Math.max(o.score ?? 0, +r.score);
    if (r.at > o.last) o.last = r.at; if (r.at < o.first) o.first = r.at;
  }
  return out;
}
export const myRoads = async () => sumRoads(await myRoadRides());
// Strade riconosciute in un giro (roadsOf in js/roads.js): v = versione del catalogo con cui si è cercato
export async function saveRoadRides(ride_id, found, v) {
  chk(await sb.from('road_rides').delete().eq('ride_id', ride_id));
  // upsert: telefono e computer possono riconoscere le strade dello stesso giro nello stesso momento
  if (found.length) chk(await sb.from('road_rides').upsert(found.map(f => ({ ride_id, road_id: f.r.id, dir: f.dir, curves: f.curves, lean: f.lean, lean_max: f.lean_max, score: f.score }))));
  chk(await sb.from('rides').update({ roads_v: v }).eq('id', ride_id));
  changed();
}
// Giudizio su una strada: patch { asphalt } o { traffic }, da 1 (peggio) a 3 (meglio)
export async function reviewRoad(r, patch) {
  chk(await sb.from('road_reviews').upsert({ road_id: r.id, user_id: me.id, name: r.name.slice(0, 120), lat: r.lat, lon: r.lon, updated_at: new Date().toISOString(), ...patch }));
  changed();
}

// ------------------------------------------------------------ garage
export const garage = cached('garage', async () => chk(await sb.rpc('my_garage')) || []);
export async function addBike(b) {
  const { id } = chk(await sb.from('bikes').insert({ ...b, owner_id: me.id }).select('id').single());
  changed();
  return id;
}
// I giri già fatti diventano di questa moto; il contachilometri scritto adesso li comprende già (odo_at = ora).
export async function linkRides(id) { chk(await sb.from('rides').update({ bike_id: id }).eq('owner_id', me.id).is('bike_id', null)); changed(); }
export async function updateBike(id, patch) { chk(await sb.from('bikes').update(patch).eq('id', id)); changed(); }
export async function deleteBike(id) { chk(await sb.from('bikes').delete().eq('id', id)); changed(); }
export async function saveService(bike_id, id, row) {
  chk(await (id ? sb.from('bike_services').update(row).eq('id', id) : sb.from('bike_services').insert({ ...row, bike_id })));
  changed();
}
export async function deleteService(id) { chk(await sb.from('bike_services').delete().eq('id', id)); changed(); }

// ------------------------------------------------------------ gruppi
export const myGroups = cached('myGroups', async () => {
  const rows = chk(await sb.from('group_members').select('role, groups(id, name, owner_id, invite_code, created_at, group_members(user_id, profiles(display_name)))').eq('user_id', me.id));
  return rows.map(r => { const { group_members: m, ...g } = r.groups || {}; return { ...g, role: r.role, people: (m || []).filter(x => x.user_id !== me.id).map(x => x.profiles?.display_name || '?') }; }).filter(g => g.id).sort((a, b) => a.name.localeCompare(b.name));
});
export async function createGroup(name) {
  const id = crypto.randomUUID();
  chk(await sb.from('groups').insert({ id, name }));
  changed();
  return id;
}
export const getGroup = cached('getGroup', async id => chk(await sb.from('groups').select('*').eq('id', id).maybeSingle()), { keep: false, max: 6 });
export async function renameGroup(id, name) { chk(await sb.from('groups').update({ name }).eq('id', id)); changed(); }
export async function deleteGroup(id) { chk(await sb.from('groups').delete().eq('id', id)); changed(); }
export async function newInviteCode(id) {
  const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  chk(await sb.from('groups').update({ invite_code: code }).eq('id', id));
  changed();
  return code;
}
export const groupMembers = cached('groupMembers', async id =>
  chk(await sb.from('group_members').select('user_id, role, joined_at, allow_reset, profiles(username, display_name)').eq('group_id', id).order('joined_at')), { keep: false, max: 6 });
export async function removeMember(gid, uid) { chk(await sb.from('group_members').delete().eq('group_id', gid).eq('user_id', uid)); changed(); }
export async function groupPreview(code) { return (chk(await sb.rpc('group_preview', { code })) || [])[0] || null; }
export async function joinGroup(code) { const g = chk(await sb.rpc('join_group', { code })); changed(); return g; }
export async function findUser(username) {
  // uguaglianza esatta (la colonna è citext, quindi senza distinzione di maiuscole):
  // con ilike "_" e "*" farebbero da jolly e si troverebbe la persona sbagliata
  return chk(await sb.from('profiles').select('id, username, display_name').eq('username', username.trim()).maybeSingle());
}
export async function inviteUser(gid, username) {
  const p = await findUser(username);
  if (!p) throw new Error('Nessun utente con questo nome.');
  const mem = chk(await sb.from('group_members').select('user_id').eq('group_id', gid).eq('user_id', p.id));
  if (mem.length) throw new Error(`${p.display_name} è già nel gruppo.`);
  await sb.from('group_invites').delete().eq('group_id', gid).eq('invitee_id', p.id);
  const id = crypto.randomUUID();
  chk(await sb.from('group_invites').insert({ id, group_id: gid, invitee_id: p.id }));
  changed();
  await sb.functions.invoke('notify', { body: { kind: 'invite', id } });
  return p;
}
// dal server col nome del gruppo: chi è solo invitato non ne può ancora leggere la riga
export const myInvites = cached('myInvites', async () => chk(await sb.rpc('my_invites')) || []);
export async function answerInvite(id, accept) { const g = chk(await sb.rpc('answer_invite', { invite: id, accept })); changed(); return g; }
export async function resetMemberPassword(user_id, password) {
  const { data, error } = await sb.functions.invoke('reset-password', { body: { user_id, password } });
  if (error) {
    let msg = 'Non è stato possibile cambiare la password.';
    const k = await fnError(error);
    if (k === 'forbidden') msg = 'Si può fare solo per i membri che lo hanno permesso nella pagina del gruppo.';
    else if (k === 'weak_password') msg = 'La password deve avere almeno 6 caratteri.';
    throw new Error(msg);
  }
  return data;
}

// ------------------------------------------------------------ uscite di gruppo
// solo dei miei gruppi: lo garantiscono le regole del database, senza dover leggere prima i gruppi
export const activeSessions = cached('activeSessions', async () => {
  const since = new Date(Date.now() - 18 * 3600e3).toISOString();
  return chk(await sb.from('group_sessions').select('*, groups(name)').is('ended_at', null).gte('started_at', since).order('started_at', { ascending: false }));
});
export const groupSessions = cached('groupSessions', async gid =>
  chk(await sb.from('group_sessions').select('*').eq('group_id', gid).order('started_at', { ascending: false }).limit(50)), { keep: false, max: 6 });
export async function getSession(id) { return chk(await sb.from('group_sessions').select('*, groups(name)').eq('id', id).maybeSingle()); }
export async function startSession(group_id, name) {
  const id = crypto.randomUUID();
  chk(await sb.from('group_sessions').insert({ id, group_id, name }));
  changed();
  sb.functions.invoke('notify', { body: { kind: 'session', id } }).catch(() => {});
  return id;
}
export async function endSession(id) { chk(await sb.from('group_sessions').update({ ended_at: new Date().toISOString() }).eq('id', id)); changed(); }

// ------------------------------------------------------------ posizione live
export async function pushPosition(p) {
  const { error } = await sb.from('live_positions').upsert({ user_id: me.id, updated_at: new Date().toISOString(), active: true, ...p });
  if (error) console.warn('live', error);
}
// Spegne una posizione rimasta accesa da una registrazione chiusa male (ferma da più di 2 minuti).
export async function stopStalePosition() {
  await sb.from('live_positions').update({ active: false, session_id: null, follow_token: null, notify_ids: [] })
    .eq('user_id', me.id).eq('active', true).lt('updated_at', new Date(Date.now() - 120000).toISOString());
}
export async function stopPosition() {
  await sb.from('live_positions').update({ active: false, session_id: null, follow_token: null, notify_ids: [] }).eq('user_id', me.id);
}
export async function sessionPositions(sid) {
  return chk(await sb.from('live_positions').select('*, profiles(display_name)').eq('session_id', sid).eq('active', true));
}
// allarmi aperti di un'uscita (per il cruscotto e la pagina dell'uscita)
export async function sessionAlerts(sid) {
  return chk(await sb.from('alerts').select('id, user_id, lat, lon, created_at, profiles(display_name)').eq('session_id', sid).eq('status', 'sent').order('created_at', { ascending: false }));
}
export async function followPosition(token) { return (chk(await sb.rpc('get_follow_position', { token })) || [])[0] || null; }

// Canali in tempo reale: si aprono e si chiudono solo da qui. sb.channel(nome) restituisce il canale di prima se non è ancora
// chiuso, e la chiusura va e torna dal server: mettersi in ascolto su quello dà errore o, peggio, non fa niente e non lo dice.
// Così, riaprendo la pagina di un'uscita, la mappa dal vivo restava ferma. Chi riapre un nome aspetta che l'altro sia chiuso.
// setup(ch) mette i gestori e si iscrive; torna { ch, close() }, con ch vuoto finché si aspetta.
const closing = new Map(), closed = new WeakSet();
function closeChannel(ch) {
  if (closed.has(ch)) return;                    // chiuderlo due volte toglierebbe anche quello nuovo con lo stesso nome
  closed.add(ch);
  const p = sb.removeChannel(ch).catch(() => {}).then(() => { if (closing.get(ch.topic) === p) closing.delete(ch.topic); });
  closing.set(ch.topic, p);
}
export function channel(name, config, setup) {
  let gone = false;
  const topic = 'realtime:' + name, before = () => sb.getChannels().find(c => c.topic === topic);
  const it = { ch: null, close() { gone = true; if (it.ch) closeChannel(it.ch); it.ch = null; } };
  (async () => {
    while (!gone && before()) { closeChannel(before()); if (!closing.has(topic)) break; await closing.get(topic); }
    if (!gone) { it.ch = sb.channel(name, { config }); setup(it.ch); }
  })();
  return it;
}
// Cruscotto dal vivo per chi ha il link: canale Realtime di solo passaggio (broadcast, niente
// tabelle né righe salvate), col token segreto del link nel nome. Chi guarda si annuncia con la
// presenza e il pilota manda i dati solo se c'è qualcuno: senza spettatori non parte nulla.
const cockpitTopic = token => 'cockpit:' + token;
export function cockpitFeed(token) {
  let watchers = 0;
  const c = channel(cockpitTopic(token), { broadcast: { self: false, ack: false }, presence: { key: 'rider' } },
    ch => ch.on('presence', { event: 'sync' }, () => { watchers = Object.keys(ch.presenceState()).filter(k => k !== 'rider').length; }).subscribe());
  return {
    get watchers() { return watchers; },
    send(payload) { c.ch?.send({ type: 'broadcast', event: 'c', payload }).catch(() => {}); },
    stop: c.close,
  };
}
export function cockpitWatch(token, onData) {
  return channel(cockpitTopic(token), { presence: { key: crypto.randomUUID() } },
    ch => ch.on('broadcast', { event: 'c' }, m => onData(m.payload)).subscribe(s => { if (s === 'SUBSCRIBED') ch.track({}); })).close;
}
// Canale della voce (js/radio.js). In un'uscita è privato: entra solo chi è nel gruppo, finché l'uscita è in
// corso (regole nel database). Con chi segue il link è pubblico, col token segreto del link nel nome.
export function voiceChannel({ session_id, token }) {
  let c = null;
  return {
    join(onMsg, onReady) {
      c = channel(session_id ? 'voce:' + session_id : 'voce-link:' + token, { private: !!session_id, broadcast: { self: false, ack: false } },
        ch => ch.on('broadcast', { event: 'v' }, m => onMsg(m.payload)).subscribe(s => { if (s === 'SUBSCRIBED') onReady(); }));
    },
    send(payload) { if (c?.ch?.state === 'joined') c.ch.send({ type: 'broadcast', event: 'v', payload }).catch(() => {}); },
    leave() { c?.close(); },
  };
}
// persone dei miei gruppi: tra loro si scelgono gli amici da avvisare
export const friends = cached('friends', async () => {
  const gids = (await myGroups()).map(g => g.id);
  if (!gids.length) return [];
  const rows = chk(await sb.from('group_members').select('user_id, profiles(display_name, username)').in('group_id', gids));
  const m = new Map();
  for (const r of rows) if (r.user_id !== me.id) m.set(r.user_id, r.profiles);
  return [...m].map(([id, p]) => ({ id, ...p })).sort((a, b) => a.display_name.localeCompare(b.display_name));
});

// ------------------------------------------------------------ allarmi
// Si può ripetere con lo stesso id: se l'allarme era già stato inserito si passa all'invio.
export async function raiseAlert({ id = crypto.randomUUID(), session_id, lat, lon, notify_ids, follow_token }) {
  const { error } = await sb.from('alerts').insert({ id, session_id: session_id || null, lat, lon, notify_ids: notify_ids || [], follow_token: follow_token || null });
  if (error && error.code !== '23505') throw error;
  changed();
  const r = await sb.functions.invoke('notify', { body: { kind: 'alert', id } });
  // senza questo controllo un invio fallito sembrerebbe "nessuno da avvisare"
  if (r.error) throw r.error;
  return { id, result: r.data };
}
export async function resolveAlert(id, own) {
  chk(await sb.from('alerts').update({ status: 'resolved' }).eq('id', id));
  changed();
  if (own) sb.functions.invoke('notify', { body: { kind: 'alert_ok', id } }).catch(() => {});
}
export async function getAlert(id) { return chk(await sb.from('alerts').select('*, profiles(display_name)').eq('id', id).maybeSingle()); }

// ------------------------------------------------------------ notifiche
export const notifications = cached('notifications', async () =>
  chk(await sb.from('notifications').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(50)));
export async function markRead() { await sb.from('notifications').update({ read: true }).eq('user_id', me.id).eq('read', false); }
export async function unreadCount() {
  const { count } = await sb.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', me.id).eq('read', false);
  return count || 0;
}

function b64ToBytes(s) {
  const p = '='.repeat((4 - (s.length % 4)) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}
export function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
// serviceWorker.ready non si risolve mai se il service worker non si è installato: si aspetta poco
async function swReady(ms = 4000) {
  return Promise.race([navigator.serviceWorker.ready, new Promise(res => setTimeout(() => res(null), ms))]);
}
// Attive solo se l'iscrizione di questo telefono appartiene all'account attuale
// (su un telefono usato prima da un altro account potrebbe essere sua).
export async function pushState() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await swReady();
  if (!reg) return 'unsupported';
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return 'off';
  const mine = chk(await sb.from('push_subscriptions').select('id').eq('endpoint', sub.endpoint));
  return mine.length ? 'on' : 'off';
}
// Dopo l'accesso: se il telefono è già iscritto alle notifiche, l'iscrizione passa all'account attuale.
export async function syncPush() {
  if (!me.id || !pushSupported() || Notification.permission !== 'granted') return;
  const reg = await swReady();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) await claimPush(sub);
}
async function claimPush(sub) {
  const j = sub.toJSON();
  chk(await sb.rpc('claim_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth }));
}
export async function subscribePush() {
  if (!pushSupported()) throw new Error('Questo browser non può ricevere avvisi.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Hai negato il permesso: per gli avvisi riattivalo nelle impostazioni del browser, alla voce Notifiche.');
  const reg = await swReady();
  if (!reg) throw new Error('Avvisi non disponibili: ricarica l\'app e riprova.');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
  await claimPush(sub);
}
export async function unsubscribePush() {
  if (!pushSupported()) return;
  const reg = await swReady();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
}

// ------------------------------------------------------------ diagnostica
// Invio di una registrazione diagnostica (già compressa e in base64 a pezzi). Se un invio
// precedente si era interrotto, riprende dalle parti mancanti.
export async function uploadDiag(meta, parts, { gz, bytes }, onProgress) {
  const { error } = await sb.from('diag_uploads').insert({
    id: meta.id, ride_id: meta.rideId || null, title: meta.title ? String(meta.title).slice(0, 100) : null,
    started_at: new Date(meta.startedAt).toISOString(), duration_s: Math.round((meta.durationMs || 0) / 1000),
    bytes, parts: parts.length, gz,
  });
  if (error && error.code !== '23505') throw error;
  const have = new Set((chk(await sb.from('diag_parts').select('seq').eq('upload_id', meta.id)) || []).map(r => r.seq));
  for (let i = 0; i < parts.length; i++) {
    if (!have.has(i)) chk(await sb.from('diag_parts').insert({ upload_id: meta.id, seq: i, data: parts[i] }));
    onProgress && onProgress((i + 1) / parts.length);
  }
}

// ------------------------------------------------------------ amministrazione
// Solo per chi è in public.admins: le funzioni del database rifiutano gli altri.
export const isAdmin = cached('isAdmin', async () => !!chk(await sb.rpc('is_admin')));
export async function adminOverview() { return chk(await sb.rpc('admin_overview')); }
export async function adminUsers(q = '') { return chk(await sb.rpc('admin_users', { q, lim: 200 })) || []; }
export async function adminRides() { return chk(await sb.rpc('admin_rides', { lim: 100 })) || []; }
export async function adminDiag() { return chk(await sb.rpc('admin_diag')) || []; }
export async function adminAlerts() { return chk(await sb.rpc('admin_alerts')) || []; }
export async function adminDiagFile(d, onProgress) {
  let b64 = '';
  for (let i = 0; i < d.parts; i++) {
    b64 += chk(await sb.rpc('admin_diag_part', { upload: d.id, part: i })) || '';
    onProgress && onProgress((i + 1) / d.parts);
  }
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: d.gz ? 'application/gzip' : 'application/json' });
}

// ------------------------------------------------------------ analisi AI (funzione edge coach)
// La funzione risponde subito con la riga "in corso" (status pending) e la completa in sottofondo:
// l'app rilegge la riga con aiAnalysisNow finché non è pronta.
const AI_COLS = 'id, kind, ride_id, rides_count, last_ride_at, model, text, status, error, created_at, updated_at';
async function aiRow(kind, rideId) {
  let q = sb.from('ai_analyses').select(AI_COLS).eq('owner_id', me.id).eq('kind', kind);
  if (rideId) q = q.eq('ride_id', rideId);
  return chk(await q.maybeSingle());
}
// non resta sul telefono: lo stato (in corso / pronta) deve venire dal server
export const aiAnalysis = cached('aiAnalysis', (kind, rideId = null) => aiRow(kind, rideId), { keep: false, max: 6 });
export const aiAnalysisNow = (kind, rideId = null) => aiRow(kind, rideId);
const AI_ERR = {
  limite: 'Il servizio AI gratuito ha raggiunto il limite di richieste: riprova più tardi.',
  limite_personale: 'Hai chiesto molte analisi oggi: riprova domani.',
  pochi_giri: "Servono almeno 3 giri veri per l'analisi complessiva.",
  ai_non_configurata: 'Analisi AI non ancora attiva.',
  modello: 'Il modello AI non è disponibile in questo momento: riprova più tardi.',
  credito: 'Il servizio AI non è disponibile in questo momento.',
  lento: "L'AI gratuita è lenta o occupata in questo momento: riprova tra qualche minuto.",
};
export const aiErrText = code => AI_ERR[code] || "L'analisi non è riuscita: riprova più tardi.";
// Chiede l'analisi e legge il testo mentre il modello lo scrive (righe JSON, vedi la funzione coach).
// on: { riga(r), pezzo(testo), dacapo(), fine(r) }. Restituisce la riga finale; se il flusso si
// interrompe a metà (schermo spento, rete) restituisce null: l'analisi continua sul server e la
// scheda la ritrova rileggendo la riga.
export async function requestAnalysis(body, on = {}) {
  const { data: { session } } = await sb.auth.getSession();
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/coach`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session?.access_token}`, apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, stream: true }),
    });
  } catch { throw new Error('Connessione assente: riprova quando hai rete.'); }
  if (!res.ok) {
    let code = '';
    try { code = (await res.json()).error; } catch {}
    throw new Error(aiErrText(code));
  }
  changed();
  // risposta normale (analisi già pronta o già in corso): nessun flusso
  if (!(res.headers.get('content-type') || '').includes('ndjson')) return res.json();
  const rd = res.body.getReader(), dec = new TextDecoder();
  let buf = '', last = null;
  try {
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line) continue;
        const o = JSON.parse(line);
        if (o.t === 'riga') { last = o.riga; on.riga?.(o.riga); }
        else if (o.t === 'pezzo') on.pezzo?.(o.x);
        else if (o.t === 'dacapo') on.dacapo?.();
        else if (o.t === 'fine') { changed(); return o.riga; }
        else if (o.t === 'errore') { changed(); throw Object.assign(new Error(aiErrText(o.error)), { ai: true }); }
      }
    }
  } catch (e) { if (e.ai) throw e; }
  return null;
}
