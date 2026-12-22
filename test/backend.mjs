// Controlli sul backend vero (regole di accesso, funzioni): node test/backend.mjs
// Crea utenti di prova "zz_…": alla fine vanno cancellati da chi ha accesso al database:
//   delete from auth.users where email like 'zz\_%@users.piega.app';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL as U, SUPABASE_KEY as K, LOGIN_DOMAIN } from '../js/config.js';

const tag = Math.random().toString(36).slice(2, 7);
const client = () => createClient(U, K, { auth: { persistSession: false, autoRefreshToken: false } });
async function user(name) {
  const c = client(), username = `zz_${tag}_${name}`;
  const r = await c.auth.signUp({ email: `${username}@${LOGIN_DOMAIN}`, password: 'provaprova1', options: { data: { username, display_name: name } } });
  if (r.error) throw r.error;
  return { c, id: r.data.user.id, username };
}
let fails = 0, n = 0;
const ok = (label, v, extra = '') => { n++; if (!v) fails++; console.log(`${v ? 'OK  ' : 'FAIL'} ${label}${extra ? '  ·  ' + extra : ''}`); };
const rows = r => (r.data || []).length;
const fnErr = async r => { try { return (await r.error.context.json()).error; } catch { return r.error?.message; } };

const a = await user('a'), b = await user('b'), anon = client();
const A = a.c, B = b.c;

// ---------------------------------------------------------------- gruppi e giri
const gid = crypto.randomUUID();
ok('A crea un gruppo', !(await A.from('groups').insert({ id: gid, name: 'Prova' })).error);
const code = (await A.from('groups').select('invite_code').eq('id', gid).single()).data?.invite_code;
ok('B non vede il gruppo prima di entrare', rows(await B.from('groups').select().eq('id', gid)) === 0);
ok('B entra col codice', !(await B.rpc('join_group', { code })).error);
ok('B vede i membri', rows(await B.from('group_members').select().eq('group_id', gid)) === 2);
ok('A non può cambiare il creatore del gruppo', !!(await A.from('groups').update({ owner_id: b.id }).eq('id', gid)).error);
ok('A rinomina il gruppo', !(await A.from('groups').update({ name: 'Prova 2' }).eq('id', gid)).error);
ok('B non rinomina il gruppo', rows(await B.from('groups').update({ name: 'x' }).eq('id', gid).select()) === 0);
const sid = crypto.randomUUID();
ok('B avvia un\'uscita', !(await B.from('group_sessions').insert({ id: sid, group_id: gid, name: 'Uscita' })).error);
ok('A non può riscrivere chi l\'ha avviata', !!(await A.from('group_sessions').update({ started_by: a.id }).eq('id', sid)).error);
const now = new Date().toISOString(), rPriv = crypto.randomUUID(), rGrp = crypto.randomUUID();
ok('A salva un giro privato', !(await A.from('rides').insert({ id: rPriv, title: 'privato', started_at: now, ended_at: now, start_lat: 45, start_lon: 9 })).error);
ok('A salva un giro nell\'uscita', !(await A.from('rides').insert({ id: rGrp, title: 'uscita', group_id: gid, session_id: sid, started_at: now, ended_at: now })).error);
ok('B non vede il giro privato', rows(await B.from('rides').select().eq('id', rPriv)) === 0);
ok('B vede il giro dell\'uscita', rows(await B.from('rides').select().eq('id', rGrp)) === 1);
ok('B non modifica il giro di A', rows(await B.from('rides').update({ title: 'x' }).eq('id', rGrp).select()) === 0);
ok('nessuno cambia il proprio nome utente', !!(await A.from('profiles').update({ username: 'zz_' + tag + '_x' }).eq('id', a.id)).error);
ok('nome visibile modificabile', !(await A.from('profiles').update({ display_name: 'A' }).eq('id', a.id)).error);

// ---------------------------------------------------------------- posizione e allarmi
ok('B manda la posizione nell\'uscita', !(await B.from('live_positions').upsert({ user_id: b.id, session_id: sid, lat: 45, lon: 9 })).error);
ok('A vede la posizione di B', rows(await A.from('live_positions').select().eq('user_id', b.id)) === 1);
ok('chi non ha accesso non vede posizioni', rows(await anon.from('live_positions').select()) === 0);
ok('i membri usano le funzioni delle regole', (await B.rpc('session_group', { sid })).data === gid);
ok('chi non ha accesso non le usa', !!(await anon.rpc('session_group', { sid })).error);
{ const t = await anon.rpc('username_taken', { u: a.username }); ok('chi si registra controlla i nomi usati', !t.error && t.data === true); }
const alertId = crypto.randomUUID();
ok('B lancia un allarme', !(await B.from('alerts').insert({ id: alertId, session_id: sid, lat: 45, lon: 9 })).error);
ok('A vede l\'allarme', rows(await A.from('alerts').select().eq('id', alertId)) === 1);
ok('A non sposta la posizione dell\'allarme', !!(await A.from('alerts').update({ lat: 1 }).eq('id', alertId)).error);
ok('A può chiudere l\'allarme', !(await A.from('alerts').update({ status: 'resolved' }).eq('id', alertId)).error);
ok('notifiche non scrivibili dall\'app', !!(await A.from('notifications').insert({ user_id: b.id, kind: 'alert', title: 'x' })).error);

// ---------------------------------------------------------------- password: permesso del membro
let r = await A.functions.invoke('reset-password', { body: { user_id: b.id, password: 'nuovapass1' } });
ok('reset del creatore rifiutato senza permesso', !!r.error && (await fnErr(r)) === 'forbidden');
ok('B non può cambiare il proprio ruolo', !!(await B.from('group_members').update({ role: 'owner' }).eq('group_id', gid).eq('user_id', b.id)).error);
ok('A non può dare il permesso al posto di B', rows(await A.from('group_members').update({ allow_reset: true }).eq('group_id', gid).eq('user_id', b.id).select()) === 0);
ok('B dà il permesso', rows(await B.from('group_members').update({ allow_reset: true }).eq('group_id', gid).eq('user_id', b.id).select()) === 1);
r = await B.functions.invoke('reset-password', { body: { user_id: a.id, password: 'nuovapass1' } });
ok('un membro non può reimpostare la password del creatore', !!r.error);
r = await A.functions.invoke('reset-password', { body: { user_id: b.id, password: 'nuovapass1' } });
ok('reset del creatore con permesso', !r.error && r.data?.ok === true, r.error ? await fnErr(r) : '');
ok('B entra con la nuova password', !(await client().auth.signInWithPassword({ email: `${b.username}@${LOGIN_DOMAIN}`, password: 'nuovapass1' })).error);
const nb = (await B.from('notifications').select('kind, title').eq('kind', 'account')).data || [];
ok('B riceve la notifica del cambio', nb.length === 1, nb[0]?.title || '');

// ---------------------------------------------------------------- codice di recupero
ok('all\'inizio A non ha un codice', (await A.rpc('has_recovery_code')).data === false);
r = await A.functions.invoke('account-recovery', { body: { action: 'create' } });
const rc = r.data?.code;
ok('A genera un codice', /^[2-9A-HJKMNP-Z]{4}(-[2-9A-HJKMNP-Z]{4}){3}$/.test(rc || ''), rc ? rc.slice(0, 4) + '-…' : await fnErr(r));
ok('ora A ha un codice', (await A.rpc('has_recovery_code')).data === true);
ok('la tabella dei codici è inaccessibile', !!(await A.from('recovery_codes').select()).error || rows(await A.from('recovery_codes').select()) === 0);
ok('verifica del codice non chiamabile dall\'app', !!(await A.rpc('recovery_check', { uid: a.id, candidate: 'x' })).error);
r = await anon.functions.invoke('account-recovery', { body: { action: 'create' } });
ok('senza accesso non si genera un codice', !!r.error && (await fnErr(r)) === 'not_authenticated');
r = await anon.functions.invoke('account-recovery', { body: { action: 'reset', username: a.username, code: 'AAAA-BBBB-CCCC-DDDD', password: 'altrapass1' } });
ok('codice sbagliato rifiutato', !!r.error && (await fnErr(r)) === 'invalid');
r = await anon.functions.invoke('account-recovery', { body: { action: 'reset', username: a.username, code: rc.toLowerCase().replace(/-/g, ' '), password: 'altrapass1' } });
ok('codice giusto (anche minuscolo e con spazi): password cambiata', !r.error && r.data?.ok === true, r.error ? await fnErr(r) : '');
const A2 = client();
ok('A entra con la password nuova', !(await A2.auth.signInWithPassword({ email: `${a.username}@${LOGIN_DOMAIN}`, password: 'altrapass1' })).error);
r = await A.functions.invoke('account-recovery', { body: { action: 'create' } });
ok('le sessioni aperte prima del cambio sono chiuse', !!r.error && (await fnErr(r)) === 'not_authenticated');
r = await anon.functions.invoke('account-recovery', { body: { action: 'reset', username: a.username, code: rc, password: 'terzapass1' } });
ok('il codice usato non vale più', !!r.error && (await fnErr(r)) === 'invalid');
// blocco dopo 5 errori, anche con tentativi in parallelo
r = await A2.functions.invoke('account-recovery', { body: { action: 'create' } });
ok('dopo il recupero A genera un codice nuovo', !!r.data?.code);
const tries = await Promise.all(Array.from({ length: 8 }, () =>
  anon.functions.invoke('account-recovery', { body: { action: 'reset', username: a.username, code: 'AAAA-BBBB-CCCC-DDDD', password: 'altrapass2' } }).then(fnErr)));
ok('dopo 5 errori il recupero si blocca', tries.filter(x => x === 'locked').length >= 3, tries.join(','));

// ---------------------------------------------------------------- notifiche push sullo stesso telefono
const ep = `https://push.example.invalid/${tag}`, sub = { p_endpoint: ep, p_p256dh: 'k', p_auth: 'a' };
ok('B iscrive il telefono alle notifiche', !(await B.rpc('claim_push_subscription', sub)).error);
ok('A (stesso telefono, dopo) prende l\'iscrizione', !(await A2.rpc('claim_push_subscription', sub)).error);
ok('l\'iscrizione ora è di A', rows(await A2.from('push_subscriptions').select().eq('endpoint', ep)) === 1);
ok('B non la vede più', rows(await B.from('push_subscriptions').select().eq('endpoint', ep)) === 0);
ok('senza accesso non si iscrive', !!(await anon.rpc('claim_push_subscription', sub)).error);
await A2.from('push_subscriptions').delete().eq('endpoint', ep);

// ---------------------------------------------------------------- eliminazione del gruppo con giri dentro
ok('A elimina il gruppo con giri nelle uscite', !(await A2.from('groups').delete().eq('id', gid)).error);
const rg = (await A2.from('rides').select('group_id, session_id').eq('id', rGrp).single()).data;
ok('il giro resta ad A, staccato dal gruppo', rg && rg.group_id === null && rg.session_id === null);
await A2.from('rides').delete().in('id', [rPriv, rGrp]);
await B.from('live_positions').delete().eq('user_id', b.id);

// ---------------------------------------------------------------- garage: privato
const bk = (await A2.from('bikes').insert({ name: 'Moto prova', odo_km: 12000, odo_at: new Date(Date.now() - 864e5).toISOString() }).select('id').single()).data?.id;
ok('A aggiunge una moto', !!bk);
ok('A aggiunge una scadenza', !(await A2.from('bike_services').insert({ bike_id: bk, name: 'Olio', every_km: 6000, last_km: 10000 })).error);
ok('una scadenza senza chilometri né mesi è rifiutata', !!(await A2.from('bike_services').insert({ bike_id: bk, name: 'Vuota' })).error);
const rb = crypto.randomUUID(), rbB = crypto.randomUUID(), rideRow = { title: 'g', started_at: new Date().toISOString(), ended_at: new Date().toISOString(), distance_m: 25000 };
ok('A lega un giro alla moto', !(await A2.from('rides').insert({ ...rideRow, id: rb, bike_id: bk })).error);
const gar = (await A2.rpc('my_garage')).data;
ok('i chilometri crescono col giro', gar?.length === 1 && Math.abs(gar[0].km - 12025) < 0.01 && gar[0].rides === 1 && gar[0].services.length === 1, JSON.stringify(gar)?.slice(0, 140));
ok('B non vede la moto di A', rows(await B.from('bikes').select().eq('id', bk)) === 0 && rows(await B.from('bike_services').select().eq('bike_id', bk)) === 0 && (await B.rpc('my_garage')).data?.length === 0);
ok('B non modifica né aggiunge scadenze alla moto di A', rows(await B.from('bikes').update({ name: 'x' }).eq('id', bk).select()) === 0 && !!(await B.from('bike_services').insert({ bike_id: bk, name: 'x', every_km: 1000 })).error);
await B.from('rides').insert({ ...rideRow, id: rbB, bike_id: bk });
ok('B non lega un suo giro alla moto di A', (await B.from('rides').select('bike_id').eq('id', rbB).single()).data?.bike_id === null);
ok('senza accesso il garage è chiuso', !!(await anon.rpc('my_garage')).error && rows(await anon.from('bikes').select()) === 0);
ok('eliminata la moto, il giro resta', !(await A2.from('bikes').delete().eq('id', bk)).error && (await A2.from('rides').select('bike_id').eq('id', rb).single()).data?.bike_id === null);
await A2.from('rides').delete().eq('id', rb); await B.from('rides').delete().eq('id', rbB);

// ---------------------------------------------------------------- backoffice: solo amministratori
ok('un utente normale non è admin', (await B.rpc('is_admin')).data === false);
for (const [f, args] of [['admin_overview', {}], ['admin_users', { q: '' }], ['admin_rides', {}], ['admin_diag', {}], ['admin_alerts', {}], ['admin_diag_part', { upload: gid, part: 0 }]]) {
  const r = await B.rpc(f, args);
  ok(`${f} rifiutata a chi non è admin`, !!r.error && /not_admin/.test(r.error.message), r.error?.message || 'nessun errore');
}
ok('admin_overview rifiutata senza accesso', !!(await anon.rpc('admin_overview')).error);
ok('tabella admins non leggibile', rows(await B.from('admins').select()) === 0);
ok('admin_check non chiamabile dall\'app', !!(await B.rpc('admin_check')).error);

console.log(`\n${n - fails}/${n} controlli superati · utenti di prova: zz_${tag}_a, zz_${tag}_b`);
process.exit(fails ? 1 : 0);
