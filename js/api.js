// Accesso a Supabase: login, giri, gruppi, posizione live, notifiche.
import { SUPABASE_URL, SUPABASE_KEY, LOGIN_DOMAIN, VAPID_PUBLIC_KEY } from './config.js';
import { encode, stats } from './track.js';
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
};
export function errText(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e);
  for (const k in ERR) if (m.includes(k)) return ERR[k];
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Connessione assente: riprova quando hai rete.';
  if (/Password should be/i.test(m)) return 'La password deve avere almeno 6 caratteri.';
  return m;
}
const chk = ({ data, error }) => { if (error) throw error; return data; };

const emailOf = u => `${u.trim().toLowerCase()}@${LOGIN_DOMAIN}`;
export const USERNAME_RX = /^[A-Za-z0-9_.-]{3,24}$/;

export async function signUp(username, password, displayName) {
  if (!USERNAME_RX.test(username)) throw new Error('Nome utente: da 3 a 24 caratteri tra lettere, numeri, punto, trattino e trattino basso.');
  const { data: taken } = await sb.rpc('username_taken', { u: username }).then(r => r, () => ({ data: false }));
  if (taken) throw new Error('Questo nome utente è già preso.');
  chk(await sb.auth.signUp({ email: emailOf(username), password,
    options: { data: { username: username.trim(), display_name: (displayName || username).trim() } } }));
  await loadMe();
}
export async function signIn(username, password) {
  chk(await sb.auth.signInWithPassword({ email: emailOf(username), password }));
  await loadMe();
}
export async function signOut() {
  // le notifiche di questo account non devono più arrivare su questo telefono
  await unsubscribePush().catch(() => {});
  me.id = null; me.profile = null; me.hasCode = null;
  await sb.auth.signOut().catch(() => {});
}
export async function loadMe() {
  const { data } = await sb.auth.getSession();
  const u = data.session?.user;
  if ((u ? u.id : null) !== me.id) me.hasCode = null;
  me.id = u ? u.id : null;
  me.profile = u ? (await sb.from('profiles').select('*').eq('id', u.id).maybeSingle()).data : null;
  return me;
}
export async function updateProfile(display_name) {
  chk(await sb.from('profiles').update({ display_name }).eq('id', me.id));
  me.profile.display_name = display_name;
}
export async function changePassword(password) { chk(await sb.auth.updateUser({ password })); }

// ------------------------------------------------------------ recupero password (senza email)
async function fnError(error) {
  try { return (await error.context.json()).error || ''; } catch { return ''; }
}
// Nuovo codice personale: il server lo mostra una volta sola, quello vecchio smette di valere.
export async function createRecoveryCode() {
  const { data, error } = await sb.functions.invoke('account-recovery', { body: { action: 'create' } });
  if (error || !data?.code) throw new Error('Non è stato possibile creare il codice: riprova quando hai rete.');
  me.hasCode = true;
  return data.code;
}
export async function hasRecoveryCode() {
  if (me.hasCode != null) return me.hasCode;
  const { data, error } = await sb.rpc('has_recovery_code');
  if (error) return true;  // nel dubbio (rete assente) non si mostra l'avviso
  return (me.hasCode = !!data);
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
  if (!rows.length) throw new Error('Non fai più parte di questo gruppo.');
}

// ------------------------------------------------------------ giri
const RIDE_LIST = 'id, owner_id, group_id, session_id, title, place, visibility, link_shared, started_at, duration_s, moving_s, distance_m, max_speed, avg_speed, max_lean_left, max_lean_right, max_g_lat, max_g_brake, max_g_accel, start_lat, start_lon, min_lat, max_lat, min_lon, max_lon, profiles!rides_owner_id_fkey(display_name), groups(name)';

export async function myRides() {
  return chk(await sb.from('rides').select(RIDE_LIST).eq('owner_id', me.id).order('started_at', { ascending: false }).limit(200));
}
export async function sharedWithMe() {
  const ids = chk(await sb.from('ride_shares').select('ride_id').eq('user_id', me.id)).map(r => r.ride_id);
  if (!ids.length) return [];
  return chk(await sb.from('rides').select(RIDE_LIST).in('id', ids).order('started_at', { ascending: false }));
}
export async function groupRides(gid) {
  return chk(await sb.from('rides').select(RIDE_LIST).eq('group_id', gid).order('started_at', { ascending: false }).limit(200));
}
export async function sessionRides(sid) {
  return chk(await sb.from('rides').select(RIDE_LIST).eq('session_id', sid).order('started_at'));
}
export async function getRide(id) {
  const ride = chk(await sb.from('rides').select('*, profiles!rides_owner_id_fkey(display_name), groups(name)').eq('id', id).maybeSingle());
  if (!ride) return null;
  const t = chk(await sb.from('ride_tracks').select('data').eq('ride_id', id).maybeSingle());
  return { ride, track: t?.data || null };
}
export async function getSharedRide(token) {
  const r = chk(await sb.rpc('get_shared_ride', { token }));
  if (!r || !r.length) return null;
  return { ride: { ...r[0].ride, profiles: { display_name: r[0].owner_name } }, track: r[0].track };
}
export async function updateRide(id, patch) { chk(await sb.from('rides').update(patch).eq('id', id)); }
export async function deleteRide(id) { chk(await sb.from('rides').delete().eq('id', id)); }
export async function rideShares(id) {
  return chk(await sb.from('ride_shares').select('user_id, profiles(username, display_name)').eq('ride_id', id));
}
export async function shareRideWith(id, username) {
  const p = await findUser(username);
  if (!p) throw new Error('Nessun utente con questo nome.');
  if (p.id === me.id) throw new Error('È già tuo.');
  const { error } = await sb.from('ride_shares').insert({ ride_id: id, user_id: p.id });
  if (error && !String(error.message).includes('duplicate')) throw error;
  sb.functions.invoke('notify', { body: { kind: 'share', id, users: [p.id] } }).catch(() => {});
  return p;
}
export async function unshareRide(id, uid) { chk(await sb.from('ride_shares').delete().eq('ride_id', id).eq('user_id', uid)); }
export async function searchPublic(params) { return chk(await sb.rpc('search_public_rides', params)); }

// Salvataggio: prima in locale, poi su Supabase (riprova da solo se manca la rete).
export async function saveRide({ id, t0, samples, title, visibility, group_id, session_id }) {
  const st = stats(samples);
  delete st.cum;
  const ride = {
    id, title: title || 'Giro', visibility: visibility || 'private',
    group_id: group_id || null, session_id: session_id || null,
    started_at: new Date(t0).toISOString(),
    ended_at: new Date(t0 + (samples.length ? samples[samples.length - 1].t : 0)).toISOString(),
    ...st,
  };
  const track = encode(samples, t0);
  // owner: sullo stesso telefono può poi accedere un altro account, che non deve caricarlo come suo
  await idb.putPending({ id, owner: me.id, ride, track });
  uploadPending();
  return ride;
}
// Giri in attesa di caricamento dell'account attuale.
export async function myPending() {
  return (await idb.allPending()).filter(p => !p.owner || p.owner === me.id);
}
async function placeName(lat, lon) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=${lat}&lon=${lon}&accept-language=it`, { signal: AbortSignal.timeout(5000) });
    const j = await r.json(), a = j.address || {};
    return [a.village || a.town || a.city || a.municipality || a.county, a.state].filter(Boolean).join(', ') || null;
  } catch { return null; }
}
let uploading = null;
export function uploadPending() {
  if (uploading) return uploading;
  uploading = (async () => {
    if (!me.id) return 0;
    let done = 0;
    for (const p of await myPending()) {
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
        if (error) throw error;
        const { error: e2 } = await sb.from('ride_tracks').upsert({ ride_id: p.id, data: p.track });
        if (e2) throw e2;
        await idb.delPending(p.id); done++;
      } catch (e) { console.warn('upload', e); }
    }
    return done;
  })().finally(() => { uploading = null; });
  return uploading;
}
window.addEventListener('online', () => uploadPending());

// ------------------------------------------------------------ gruppi
export async function myGroups() {
  const rows = chk(await sb.from('group_members').select('role, groups(id, name, owner_id, invite_code, created_at)').eq('user_id', me.id));
  return rows.map(r => ({ ...r.groups, role: r.role })).filter(g => g.id).sort((a, b) => a.name.localeCompare(b.name));
}
export async function createGroup(name) {
  const id = crypto.randomUUID();
  chk(await sb.from('groups').insert({ id, name }));
  return id;
}
export async function getGroup(id) { return chk(await sb.from('groups').select('*').eq('id', id).maybeSingle()); }
export async function renameGroup(id, name) { chk(await sb.from('groups').update({ name }).eq('id', id)); }
export async function deleteGroup(id) { chk(await sb.from('groups').delete().eq('id', id)); }
export async function newInviteCode(id) {
  const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  chk(await sb.from('groups').update({ invite_code: code }).eq('id', id));
  return code;
}
export async function groupMembers(id) {
  return chk(await sb.from('group_members').select('user_id, role, joined_at, allow_reset, profiles(username, display_name)').eq('group_id', id).order('joined_at'));
}
export async function removeMember(gid, uid) { chk(await sb.from('group_members').delete().eq('group_id', gid).eq('user_id', uid)); }
export async function groupPreview(code) { return (chk(await sb.rpc('group_preview', { code })) || [])[0] || null; }
export async function joinGroup(code) { return chk(await sb.rpc('join_group', { code })); }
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
  await sb.functions.invoke('notify', { body: { kind: 'invite', id } });
  return p;
}
export async function myInvites() {
  return chk(await sb.from('group_invites').select('id, status, created_at, groups(name), profiles!group_invites_inviter_id_fkey(display_name)').eq('invitee_id', me.id).eq('status', 'pending'));
}
export async function answerInvite(id, accept) { return chk(await sb.rpc('answer_invite', { invite: id, accept })); }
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
export async function activeSessions() {
  const gids = (await myGroups()).map(g => g.id);
  if (!gids.length) return [];
  const since = new Date(Date.now() - 18 * 3600e3).toISOString();
  return chk(await sb.from('group_sessions').select('*, groups(name)').in('group_id', gids).is('ended_at', null).gte('started_at', since).order('started_at', { ascending: false }));
}
export async function groupSessions(gid) {
  return chk(await sb.from('group_sessions').select('*').eq('group_id', gid).order('started_at', { ascending: false }).limit(50));
}
export async function getSession(id) { return chk(await sb.from('group_sessions').select('*, groups(name)').eq('id', id).maybeSingle()); }
export async function startSession(group_id, name) {
  const id = crypto.randomUUID();
  chk(await sb.from('group_sessions').insert({ id, group_id, name }));
  sb.functions.invoke('notify', { body: { kind: 'session', id } }).catch(() => {});
  return id;
}
export async function endSession(id) { chk(await sb.from('group_sessions').update({ ended_at: new Date().toISOString() }).eq('id', id)); }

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
export async function friends() {
  // persone dei miei gruppi: tra loro si scelgono gli amici da avvisare
  const gids = (await myGroups()).map(g => g.id);
  if (!gids.length) return [];
  const rows = chk(await sb.from('group_members').select('user_id, profiles(display_name, username)').in('group_id', gids));
  const m = new Map();
  for (const r of rows) if (r.user_id !== me.id) m.set(r.user_id, r.profiles);
  return [...m].map(([id, p]) => ({ id, ...p })).sort((a, b) => a.display_name.localeCompare(b.display_name));
}

// ------------------------------------------------------------ allarmi
// Si può ripetere con lo stesso id: se l'allarme era già stato inserito si passa all'invio.
export async function raiseAlert({ id = crypto.randomUUID(), session_id, lat, lon, notify_ids, follow_token }) {
  const { error } = await sb.from('alerts').insert({ id, session_id: session_id || null, lat, lon, notify_ids: notify_ids || [], follow_token: follow_token || null });
  if (error && error.code !== '23505') throw error;
  const r = await sb.functions.invoke('notify', { body: { kind: 'alert', id } });
  // senza questo controllo un invio fallito sembrerebbe "nessuno da avvisare"
  if (r.error) throw r.error;
  return { id, result: r.data };
}
export async function resolveAlert(id, own) {
  chk(await sb.from('alerts').update({ status: 'resolved' }).eq('id', id));
  if (own) sb.functions.invoke('notify', { body: { kind: 'alert_ok', id } }).catch(() => {});
}
export async function getAlert(id) { return chk(await sb.from('alerts').select('*, profiles(display_name)').eq('id', id).maybeSingle()); }

// ------------------------------------------------------------ notifiche
export async function notifications() {
  return chk(await sb.from('notifications').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(50));
}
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
  if (!pushSupported()) throw new Error('Questo browser non supporta le notifiche push.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Permesso per le notifiche negato.');
  const reg = await swReady();
  if (!reg) throw new Error('Notifiche non disponibili: ricarica l\'app e riprova.');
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
