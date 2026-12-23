// Toglie dal database vero gli utenti di prova e tutto quello che hanno lasciato (giri, gruppi, foto, giudizi).
//   node scripts/pulizia.mjs                 tutti
//   node scripts/pulizia.mjs zz_a zz_b       solo questi
//   --tranne zz_c,zz_d   questi restano      --prova   dice cosa toglierebbe, senza toccare niente
// Da lanciare dopo test/backend.mjs, test/e2e.cjs, test/guarda.cjs e test/perf.cjs.
// Un utente è «di prova» se il nome comincia per zz_ E la password è una di quelle delle prove: chi si chiamasse
// davvero zz_top non si tocca. Le foto non si possono togliere con l'SQL (Supabase lo vieta): si entra come ogni
// utente di prova e le toglie lui, con le stesse regole di accesso di tutti; il resto va via a cascata con l'utente.
import { execFileSync, spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY, LOGIN_DOMAIN } from '../js/config.js';

// dietro il proxy delle sessioni cloud Node lo usa solo con questa variabile
if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) process.exit(spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } }).status ?? 1);

const PASS = ['provaprova1', 'nuovapass1', 'altrapass1', 'prova-perf-123'];       // quelle usate in test/
const args = process.argv.slice(2), dry = args.includes('--prova'), ti = args.indexOf('--tranne');
const keep = ti >= 0 ? (args[ti + 1] || '').split(',') : [], only = args.filter((a, i) => !a.startsWith('--') && (ti < 0 || i !== ti + 1));
const odd = [...keep, ...only].filter(n => n && !/^zz_\w+$/.test(n)); if (odd.length) { console.log(`Non sono nomi di prova: ${odd.join(', ')}`); process.exit(2); }
const sql = q => { const out = execFileSync(new URL('./sql.sh', import.meta.url).pathname, ['-c', q], { encoding: 'utf8' }), r = JSON.parse(out.split('\nHTTP')[0]); if (!Array.isArray(r)) throw new Error(r.message || out); return r; };

const pw = `(array[${PASS.map(p => `'${p}'`)}])`;
const all = sql(`select u.id, p.username, (select i from generate_subscripts(${pw}, 1) i where u.encrypted_password = extensions.crypt((${pw})[i], u.encrypted_password)) as k,
    (select count(*) from public.rides r where r.owner_id = u.id) as giri, (select count(*) from public.groups g where g.owner_id = u.id) as gruppi,
    (select json_agg(o.name) from storage.objects o where o.bucket_id = 'foto' and o.name like u.id || '/%') as foto
  from auth.users u join public.profiles p on p.id = u.id where u.email like 'zz\\_%@${LOGIN_DOMAIN}' order by u.created_at`);
const real = all.filter(u => !u.k), go = all.filter(u => u.k && !keep.includes(u.username) && (!only.length || only.includes(u.username)));
if (real.length) console.log(`Nome da prova ma password diversa, non li tocco: ${real.map(u => u.username).join(', ')}`);
console.log(`${go.length} utenti di prova${dry ? ' da togliere' : ''}: ${go.reduce((n, u) => n + +u.giri, 0)} giri, ${go.reduce((n, u) => n + +u.gruppi, 0)} gruppi, ${go.reduce((n, u) => n + (u.foto?.length || 0), 0)} foto`);
if (dry || !go.length) { if (go.length) console.log(go.map(u => u.username).join(', ')); process.exit(0); }

for (const u of go.filter(x => x.foto?.length)) {
  const c = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${u.username.toLowerCase()}@${LOGIN_DOMAIN}`, password: PASS[u.k - 1] });
  const r = error ? { error } : await c.storage.from('foto').remove(u.foto);
  if (r.error) console.log(`foto di ${u.username} non tolte: ${r.error.message}`);
}
for (let i = 0; i < go.length; i += 50) sql(`delete from auth.users where id in (${go.slice(i, i + 50).map(u => `'${u.id}'`)})`);

// cosa resta
const [left] = sql(`select (select count(*) from auth.users where email like 'zz\\_%@${LOGIN_DOMAIN}') as prova,
  (select string_agg(username, ', ' order by created_at) from public.profiles where username not like 'zz\\_%') as persone,
  (select count(*) from storage.objects o where not exists (select 1 from auth.users u where u.id::text = split_part(o.name, '/', 1))) as orfane,
  (select count(*) from public.groups) as gruppi, (select count(*) from public.rides) as giri,
  (select string_agg(coalesce(p.username, '?'), ', ') from public.admins a left join public.profiles p on p.id = a.user_id) as admin`);
console.log(`Restano: ${left.prova} utenti di prova, ${left.orfane} foto senza padrone. Persone: ${left.persone}. Admin: ${left.admin}. Giri ${left.giri}, gruppi ${left.gruppi}.`);
process.exit(left.prova - keep.length > 0 && !only.length || +left.orfane ? 1 : 0);
