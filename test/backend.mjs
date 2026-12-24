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
{
  // un invito in attesa: chi lo riceve legge il nome del gruppo e di chi invita, non il codice; gli altri niente
  await A.from('group_invites').insert({ group_id: gid, invitee_id: b.id });
  const inv = (await B.rpc('my_invites')).data || [];
  ok('B invitato legge il nome del gruppo, non il codice', inv.length === 1 && inv[0].groups.name === 'Prova' && !!inv[0].profiles.display_name && !JSON.stringify(inv).includes(code), JSON.stringify(inv[0]?.groups));
  ok('A non vede fra i suoi inviti quello mandato a B', ((await A.rpc('my_invites')).data || []).length === 0);
  ok('senza account niente inviti', !!(await anon.rpc('my_invites')).error);
  await A.from('group_invites').delete().eq('group_id', gid).eq('invitee_id', b.id);
}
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
{
  // un accesso tolto finisce davvero: uscita chiusa, punto vecchio
  const pos = async () => rows(await A.from('live_positions').select().eq('user_id', b.id)), ft = crypto.randomUUID(), follow = async () => rows(await anon.rpc('get_follow_position', { token: ft }));
  await B.from('group_sessions').update({ ended_at: now }).eq('id', sid); ok('uscita chiusa: A non vede più dov\'è B', await pos() === 0);
  await B.from('group_sessions').update({ ended_at: null }).eq('id', sid);
  await B.from('live_positions').update({ follow_token: ft, updated_at: new Date(Date.now() - 13 * 3600e3).toISOString() }).eq('user_id', b.id);
  ok('dopo 12 ore l\'ultimo punto non si vede più, nemmeno col link «Segui»', await pos() === 0 && await follow() === 0);
  await B.from('live_positions').update({ updated_at: now }).eq('user_id', b.id); ok('un punto recente sì', await pos() === 1 && await follow() === 1);
  await B.from('live_positions').update({ follow_token: null }).eq('user_id', b.id);
}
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
ok('l\'iscrizione passa solo dalla funzione, che controlla l\'indirizzo', !!(await A2.from('push_subscriptions').insert({ user_id: a.id, endpoint: 'http://localhost/x', p256dh: 'x', auth: 'x' })).error
  && !!(await A2.from('push_subscriptions').update({ endpoint: 'http://localhost/x' }).eq('endpoint', ep)).error);
await A2.from('push_subscriptions').delete().eq('endpoint', ep);
ok('tolta dal telefono, non c\'è più', rows(await A2.from('push_subscriptions').select().eq('endpoint', ep)) === 0);

// ---------------------------------------------------------------- appunti del coach: solo di chi ha guidato, anche se il giro è pubblico
{
  const id = crypto.randomUUID(), row = { ride_id: id, data: { v: 1, n: 9, m: {} } };
  await A2.from('rides').insert({ id, owner_id: a.id, title: 'Giro col coach', started_at: now, ended_at: now, visibility: 'public' });
  ok('A salva gli appunti del suo giro, e li rifà', !(await A2.from('ride_coach').upsert(row)).error && !(await A2.from('ride_coach').upsert({ ...row, data: { v: 2, n: 9, m: {} } })).error && (await A2.from('ride_coach').select('data').eq('ride_id', id).single()).data?.data.v === 2);
  ok('il giro è pubblico, gli appunti no', rows(await B.from('rides').select('id').eq('id', id)) === 1 && rows(await B.from('ride_coach').select('ride_id').eq('ride_id', id)) === 0 && !!(await anon.from('ride_coach').select('ride_id')).error);
  ok('B non scrive appunti sul giro di A, né a nome di A', !!(await B.from('ride_coach').insert({ ...row, ride_id: id })).error && !!(await B.from('ride_coach').insert({ ...row, owner_id: a.id })).error);
  ok('B non li cambia e non li toglie', rows(await B.from('ride_coach').update({ data: {} }).eq('ride_id', id).select()) === 0 && rows(await B.from('ride_coach').delete().eq('ride_id', id).select()) === 0);
  ok('appunti troppo lunghi o non validi: rifiutati', !!(await A2.from('ride_coach').update({ data: { x: crypto.randomUUID().repeat(1200) + Array.from({ length: 1500 }, () => crypto.randomUUID()).join('') } }).eq('ride_id', id)).error && !!(await A2.from('ride_coach').update({ data: [] }).eq('ride_id', id)).error);
  await A2.from('rides').delete().eq('id', id); ok('via il giro, via gli appunti', rows(await A2.from('ride_coach').select('ride_id').eq('ride_id', id)) === 0);
}

// ---------------------------------------------------------------- la lingua degli avvisi, e chi non è entrato
ok('ognuno sceglie la sua lingua, solo fra quelle che ci sono', !(await A2.from('profiles').update({ lang: 'de' }).eq('id', a.id)).error && !!(await A2.from('profiles').update({ lang: 'xx' }).eq('id', a.id)).error && (await A2.from('profiles').select('lang').eq('id', a.id).single()).data?.lang === 'de');
ok('quella degli altri no', rows(await B.from('profiles').update({ lang: 'fr' }).eq('id', a.id).select()) === 0);
{
  // A legge in tedesco, B in italiano: lo stesso evento arriva a ognuno nella sua lingua
  const Bn = client(); await Bn.auth.signInWithPassword({ email: `${b.username}@${LOGIN_DOMAIN}`, password: 'nuovapass1' });      // (la sua sessione di prima l'ha chiusa il cambio di password)
  const gl = crypto.randomUUID(), sl = crypto.randomUUID(); await Bn.from('groups').insert({ id: gl, name: 'Lingue' });
  const code = (await Bn.from('groups').select('invite_code').eq('id', gl).single()).data?.invite_code; await A2.rpc('join_group', { code });
  await Bn.from('group_sessions').insert({ id: sl, group_id: gl, name: 'Passo' }); const r = await Bn.functions.invoke('notify', { body: { kind: 'session', id: sl } });
  const got = (await A2.from('notifications').select('title, body, url').eq('url', `#/uscita/${sl}`)).data || []; ok('un\'uscita avvisa in tedesco chi legge in tedesco', !r.error && got.length === 1 && got[0].title === 'Ausfahrt: Passo' && /„Lingue“ gestartet/.test(got[0].body), JSON.stringify(got));
  await A2.from('profiles').update({ lang: 'it' }).eq('id', a.id);
  const id = crypto.randomUUID(); await Bn.from('group_sessions').insert({ id, group_id: gl, name: 'Ritorno' }); await Bn.functions.invoke('notify', { body: { kind: 'session', id } });
  const it = (await A2.from('notifications').select('title').eq('url', `#/uscita/${id}`)).data || []; ok('tornato all\'italiano, l\'avviso dopo è in italiano', it.length === 1 && it[0].title === 'Uscita: Ritorno', JSON.stringify(it));
  await Bn.from('groups').delete().eq('id', gl);
}
for (const t of ['rides', 'alerts', 'live_positions', 'notifications', 'profiles']) ok(`senza account non si scrive in ${t}`, (await anon.from(t).delete().eq('created_at', now)).error?.code === '42501' || (await anon.from(t).insert({})).error?.code === '42501');

// ---------------------------------------------------------------- tolto dal gruppo: non si rientra da soli
{
  const mine = crypto.randomUUID(); await B.from('group_invites').insert({ id: mine, group_id: gid, inviter_id: b.id, invitee_id: b.id });     // B se lo prepara prima
  await A2.from('group_members').delete().eq('group_id', gid).eq('user_id', b.id);
  const code2 = (await A2.from('groups').select('invite_code').eq('id', gid).single()).data?.invite_code;
  ok('A toglie B: il codice d\'invito cambia', /^[0-9A-F]{8}$/.test(code2 || '') && code2 !== code);
  ok('B non rientra col codice di prima', /invalid_code/.test((await B.rpc('join_group', { code })).error?.message));
  ok('né con un invito preparato prima di essere tolto', /invite_not_found/.test((await B.rpc('answer_invite', { invite: mine, accept: true })).error?.message));
  ok('invitato di nuovo da A, B rientra', !(await B.rpc('join_group', { code: code2 })).error);
  await B.from('group_members').delete().eq('group_id', gid).eq('user_id', b.id);
  ok('se è B a uscire, il codice resta quello', (await A2.from('groups').select('invite_code').eq('id', gid).single()).data?.invite_code === code2);
}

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

// ---------------------------------------------------------------- moto nei giri degli altri: solo tipo e colore
{
  const bk2 = (await A2.from('bikes').insert({ name: 'Nome segreto', odo_km: 777, kind: 'adventure', color: '#112233' }).select('id').single()).data?.id;
  const rid = crypto.randomUUID();
  await A2.from('rides').insert({ ...rideRow, id: rid, bike_id: bk2, visibility: 'public', curves: 100, score: 7.5, lean_typ: 24, sketch: '1 abc !' });
  const lk = (await B.from('rides').select('id, bike_look').eq('id', rid).single()).data?.bike_look;
  ok('B vede tipo e colore della moto nel giro pubblico di A', lk?.kind === 'adventure' && lk?.color === '#112233');
  ok('ma non nome né chilometri', !/segreto|777/.test(JSON.stringify(lk)));
  ok('tipo di moto inventato rifiutato', !!(await A2.from('bikes').update({ kind: 'astronave' }).eq('id', bk2)).error);
  await A2.from('rides').update({ visibility: 'private' }).eq('id', rid);
  ok('col giro privato non si vede niente', rows(await B.from('rides').select('id, bike_look').eq('id', rid)) === 0);

  // -------------------------------------------------------------- strade belle: giri e giudizi
  const road = 'zz' + tag;
  ok('A segna una strada fatta', !(await A2.from('road_rides').insert({ road_id: road, ride_id: rid, curves: 40, lean: 24, lean_max: 31, score: 7.5 })).error);
  ok('B non la segna su un giro di A', !!(await B.from('road_rides').insert({ road_id: road + 'x', ride_id: rid, curves: 1, lean: 1, lean_max: 1 })).error);
  let i = (await B.rpc('roads_info', { ids: [road] })).data?.[0];
  ok('il giro privato non entra nelle medie degli altri', i?.rides === 0 && i?.my_rides === 0 && i?.lean == null && rows(await B.from('road_rides').select().eq('road_id', road)) === 0, JSON.stringify(i));
  i = (await A2.rpc('roads_info', { ids: [road] })).data?.[0];
  ok('A vede i suoi numeri sulla strada', i?.my_rides === 1 && +i?.my_lean === 24 && +i?.my_score === 7.5);
  await A2.from('rides').update({ visibility: 'public' }).eq('id', rid);
  i = (await B.rpc('roads_info', { ids: [road] })).data?.[0];
  ok('col giro pubblico le medie ci sono', i?.rides === 1 && i?.riders === 1 && +i?.lean === 24);
  ok('A e B giudicano la strada', !(await A2.from('road_reviews').insert({ road_id: road, asphalt: 3, traffic: 2 })).error && !(await B.from('road_reviews').insert({ road_id: road, asphalt: 2 })).error);
  ok('un giudizio vuoto è rifiutato', !!(await B.from('road_reviews').upsert({ road_id: road, user_id: b.id, asphalt: null, traffic: null })).error);
  i = (await anon.rpc('roads_info', { ids: [road] })).data?.[0];
  ok('le medie dei giudizi sono di tutti, chi li ha dati no', i?.reviews === 2 && +i?.asphalt === 2.5 && i?.my_asphalt == null && rows(await B.from('road_reviews').select().eq('road_id', road)) === 1);

  // -------------------------------------------------------------- Esplora
  const sp = (await B.rpc('search_public_rides', { sort: 'curves', lim: 100 })).data || [];
  ok('Esplora dà curve, voto e traccia leggera', sp.some(x => x.id === rid && x.curves === 100 && +x.score === 7.5 && x.sketch === '1 abc !'));
  ok('Esplora chiusa senza accesso', !!(await anon.rpc('search_public_rides', {})).error);

  // -------------------------------------------------------------- foto
  const jpg = new Blob([Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64')], { type: 'image/jpeg' });
  await A2.from('rides').update({ visibility: 'private' }).eq('id', rid);
  const path = `${a.id}/${rid}/${crypto.randomUUID()}.jpg`;
  const up = await A2.storage.from('foto').upload(path, jpg, { contentType: 'image/jpeg' });
  ok('A carica una foto nel suo giro', !up.error, up.error?.message);
  ok('e la registra', !(await A2.from('ride_photos').insert({ ride_id: rid, path, t_ms: 1000 })).error);
  ok('B non carica nella cartella di A', !!(await B.storage.from('foto').upload(`${a.id}/${rid}/x.jpg`, jpg, { contentType: 'image/jpeg' })).error);
  ok('B non carica nel giro di A dalla propria cartella', !!(await B.storage.from('foto').upload(`${b.id}/${rid}/x.jpg`, jpg, { contentType: 'image/jpeg' })).error);
  ok('un file che non è una foto è rifiutato', !!(await A2.storage.from('foto').upload(`${a.id}/${rid}/x.html`, new Blob(['<b>x</b>'], { type: 'text/html' }), { contentType: 'text/html' })).error);
  const see = async c => !(await c.storage.from('foto').download(path)).error;
  ok('giro privato: la foto la vede solo A', await see(A2) && !(await see(B)) && !(await see(anon)));
  await A2.from('rides').update({ link_shared: true }).eq('id', rid);
  const tok = (await A2.from('rides').select('share_token').eq('id', rid).single()).data.share_token;
  const sh = (await anon.rpc('get_shared_ride', { token: tok })).data?.[0]?.ride;
  ok('col link: moto e foto arrivano insieme al giro', sh?.bike_look?.kind === 'adventure' && sh?.photos?.[0]?.path === path && !sh.share_token);
  const sg = await anon.storage.from('foto').createSignedUrl(path, 60);
  ok('col link la foto si apre', !sg.error && await see(anon), sg.error?.message);
  const ls = await Promise.all([[anon, ''], [B, ''], [anon, a.id], [B, `${a.id}/${rid}`]].map(([c, d]) => c.storage.from('foto').list(d)));
  ok('ma nessuno può chiedere l\'elenco dei file', ls.every(x => !(x.data || []).length), ls.map(x => (x.data || []).length).join(','));
  await A2.from('rides').update({ link_shared: false }).eq('id', rid);
  ok('tolto il link, la foto si richiude', !(await see(anon)));
  await A2.from('rides').update({ link_shared: true }).eq('id', rid);
  const tok2 = (await A2.from('rides').select('share_token').eq('id', rid).single()).data.share_token, opens = async t => rows(await anon.rpc('get_shared_ride', { token: t })) === 1;
  ok('rimesso il link, quello mandato prima non torna valido', tok2 !== tok && await opens(tok2) && !(await opens(tok)));
  await A2.from('rides').update({ link_shared: false }).eq('id', rid);
  const tok3 = (await A2.from('rides').select('share_token').eq('id', rid).single()).data.share_token; await A2.from('rides').update({ link_shared: true }).eq('id', rid);
  const tok4 = (await A2.from('rides').select('share_token').eq('id', rid).single()).data.share_token;
  ok('un link letto quando era chiuso non vale quando si apre', tok3 !== tok4 && await opens(tok4) && !(await opens(tok3)));
  await A2.from('rides').update({ title: 'Titolo nuovo' }).eq('id', rid); ok('cambiare il titolo non cambia il link', await opens(tok4));
  await A2.from('rides').update({ link_shared: false }).eq('id', rid);
  const at = async () => (await A2.from('ride_photos').select('id, t_ms, lat').eq('path', path).single()).data, ph = await at();
  ok('A sposta la foto in un altro punto del giro', !(await A2.from('ride_photos').update({ t_ms: 5000, lat: 44, lon: 11 }).eq('id', ph.id)).error && (await at()).t_ms === 5000);
  await B.from('ride_photos').update({ t_ms: 9000 }).eq('id', ph.id); ok('B non sposta la foto di A', (await at()).t_ms === 5000);
  ok('della foto si cambia solo il posto (non il file)', !!(await A2.from('ride_photos').update({ path: 'x' }).eq('id', ph.id)).error);
  for (let k = 0; k < 11; k++) await A2.from('ride_photos').insert({ ride_id: rid, path: `${a.id}/${rid}/n${k}.jpg` });
  ok('al massimo 12 foto per giro', /too_many/.test((await A2.from('ride_photos').insert({ ride_id: rid, path: `${a.id}/${rid}/n12.jpg` })).error?.message || ''));
  ok('A cancella la foto', !(await A2.storage.from('foto').remove([path])).error && !!(await A2.storage.from('foto').createSignedUrl(path, 60)).error);
  await A2.from('rides').delete().eq('id', rid); await A2.from('bikes').delete().eq('id', bk2);
  await A2.from('road_reviews').delete().eq('road_id', road); await B.from('road_reviews').delete().eq('road_id', road);
}

// ---------------------------------------------------------------- voce: canale riservato a chi è nell'uscita
{
  const g2 = crypto.randomUUID(), s2 = crypto.randomUUID();
  await A2.from('groups').insert({ id: g2, name: 'Voce' }); await A2.from('group_sessions').insert({ id: s2, group_id: g2, name: 'Uscita' });
  const join = async (c, topic) => {
    await c.realtime.setAuth(); const ch = c.channel(topic, { config: { private: true, broadcast: { self: false } } }); const got = []; ch.on('broadcast', { event: 'x' }, m => got.push(m.payload));
    const st = await new Promise(res => { const t = setTimeout(() => res('TIMEOUT'), 8000); ch.subscribe(s => { if (s !== 'CLOSED') { clearTimeout(t); res(s); } }); });
    return { ch, st, got };
  };
  const code2 = (await A2.from('groups').select('invite_code').eq('id', g2).single()).data?.invite_code;
  const ja = await join(A2, 'voce:' + s2), jb0 = await join(B, 'voce:' + s2);
  ok('chi è nell\'uscita entra nel canale vocale', ja.st === 'SUBSCRIBED', ja.st);
  ok('chi non è nel gruppo resta fuori', jb0.st !== 'SUBSCRIBED', jb0.st);
  await B.removeChannel(jb0.ch); await B.rpc('join_group', { code: code2 });
  const jb = await join(B, 'voce:' + s2);
  ok('entrato nel gruppo, entra anche nella voce', jb.st === 'SUBSCRIBED', jb.st);
  await jb.ch.send({ type: 'broadcast', event: 'x', payload: { a: 1 } }); await new Promise(q => setTimeout(q, 1500));
  ok('i messaggi arrivano', ja.got.length === 1);
  await A2.removeChannel(ja.ch); await B.removeChannel(jb.ch);
  await A2.from('group_sessions').update({ ended_at: new Date().toISOString() }).eq('id', s2);
  const je = await join(A2, 'voce:' + s2); ok('finita l\'uscita il canale è chiuso', je.st !== 'SUBSCRIBED', je.st); await A2.removeChannel(je.ch);
  await A2.from('groups').delete().eq('id', g2);
}

// ---------------------------------------------------------------- cancellarsi: via tutto il proprio, ai compagni resta il gruppo
{
  const c = await user('c'), C = c.c, g3 = crypto.randomUUID(), s3 = crypto.randomUUID(), solo = crypto.randomUUID(), rc = crypto.randomUUID(), rb = crypto.randomUUID();
  await C.from('groups').insert([{ id: g3, name: 'Comune' }, { id: solo, name: 'Solo mio' }]); await C.from('group_sessions').insert({ id: s3, group_id: g3, name: 'Uscita' });
  const cd = (await C.from('groups').select('invite_code').eq('id', g3).single()).data?.invite_code; await B.rpc('join_group', { code: cd }); await A2.rpc('join_group', { code: cd });
  await A2.from('group_members').update({ allow_reset: true }).eq('group_id', g3).eq('user_id', a.id);      // si fida di C, non di chi verrà dopo
  await B.from('rides').insert({ id: rb, title: 'di B', group_id: g3, session_id: s3, started_at: now, ended_at: now });
  await C.from('rides').insert({ id: rc, title: 'di C', visibility: 'public', started_at: now, ended_at: now });
  const file = `${c.id}/${rc}/a.jpg`; await C.storage.from('foto').upload(file, new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
  ok('senza account non si cancella niente', !!(await anon.rpc('delete_my_account')).error);
  ok('con una foto ancora lì ci si ferma', /photos_left/.test((await C.rpc('delete_my_account')).error?.message || ''));
  ok('la prova a vuoto dice di sì e non cancella niente', !(await C.rpc('delete_my_account', { prova: true })).error && rows(await C.from('groups').select('id').eq('id', g3)) === 1);
  await C.storage.from('foto').remove([file]);
  const del = await C.rpc('delete_my_account'); ok('C si cancella', !del.error, del.error?.message);
  ok('non rientra', !!(await client().auth.signInWithPassword({ email: `${c.username}@${LOGIN_DOMAIN}`, password: 'provaprova1' })).error);
  ok('profilo e giro pubblico spariti', rows(await B.from('profiles').select('id').eq('id', c.id)) === 0 && rows(await B.from('rides').select('id').eq('id', rc)) === 0);
  const g = (await B.from('groups').select('owner_id, group_members(user_id, role, allow_reset)').eq('id', g3).maybeSingle()).data;
  ok('il gruppo passa a chi c\'è da più tempo', g?.owner_id === b.id && g.group_members.length === 2 && g.group_members.find(m => m.user_id === b.id)?.role === 'owner', JSON.stringify(g));
  ok('il permesso di reimpostare la password non passa al nuovo proprietario', g?.group_members.every(m => !m.allow_reset), JSON.stringify(g));
  const B2 = client(); await B2.auth.signInWithPassword({ email: `${b.username}@${LOGIN_DOMAIN}`, password: 'nuovapass1' });      // (la sua sessione di prima l'ha chiusa il cambio di password)
  const rp = await B2.functions.invoke('reset-password', { body: { user_id: a.id, password: 'nuovapass1' } }); ok('che infatti non può cambiarla', rp.error?.context?.status === 403, String(rp.error?.context?.status));
  ok('e chi l\'aveva dato riceve un avviso', rows(await A2.from('notifications').select('id').like('title', 'Se perdi la password%')) === 1);
  ok('con l\'uscita e i giri degli altri', (await B.from('rides').select('session_id').eq('id', rb).single()).data?.session_id === s3);
  ok('e chi lo riceve lo sa', rows(await B.from('notifications').select('id').eq('url', `#/gruppo/${g3}`).like('title', '%adesso è tuo')) === 1);
  await B.from('groups').delete().eq('id', g3); await B.from('rides').delete().eq('id', rb);
}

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
