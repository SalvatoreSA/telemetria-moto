-- Backoffice di amministrazione: chi è amministratore e funzioni di sola lettura per la pagina
-- #/admin. Tutte controllano is_admin() e rifiutano gli altri: nessuna tabella nuova è leggibile
-- direttamente dall'app.

create table if not exists public.admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()));
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function public.admin_check() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
end $$;
revoke execute on function public.admin_check() from public, anon, authenticated;

-- Numeri d'insieme, andamento degli ultimi 30 giorni e spazio occupato.
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform public.admin_check();
  select jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'rides', (select count(*) from public.rides),
    'rides_7d', (select count(*) from public.rides where created_at > now() - interval '7 days'),
    'km', (select coalesce(sum(distance_m), 0) / 1000 from public.rides),
    'hours', (select coalesce(sum(moving_s), 0) / 3600.0 from public.rides),
    'public_rides', (select count(*) from public.rides where visibility = 'public'),
    'groups', (select count(*) from public.groups),
    'sessions_active', (select count(*) from public.group_sessions where ended_at is null),
    'live_now', (select count(*) from public.live_positions where active and updated_at > now() - interval '2 minutes'),
    'alerts_30d', (select count(*) from public.alerts where created_at > now() - interval '30 days'),
    'push_subs', (select count(*) from public.push_subscriptions),
    'diag', (select count(*) from public.diag_uploads),
    'diag_bytes', (select coalesce(sum(bytes), 0) from public.diag_uploads),
    'db_bytes', pg_database_size(current_database()),
    'tables', (select coalesce(jsonb_agg(jsonb_build_object('name', c.relname, 'bytes', pg_total_relation_size(c.oid)) order by pg_total_relation_size(c.oid) desc), '[]')
               from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relkind = 'r'),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('d', d::date,
               'users', (select count(*) from public.profiles p where p.created_at::date = d::date),
               'rides', (select count(*) from public.rides x where x.started_at::date = d::date),
               'km', (select coalesce(sum(distance_m), 0) / 1000 from public.rides x where x.started_at::date = d::date)) order by d), '[]')
             from generate_series(current_date - 29, current_date, interval '1 day') d)
  ) into r;
  return r;
end $$;

-- Utenti con i loro numeri (ricerca per nome utente o nome visibile).
create or replace function public.admin_users(q text default '', lim integer default 100)
returns table (id uuid, username text, display_name text, created_at timestamptz,
               last_sign_in_at timestamptz, rides bigint, km double precision,
               groups bigint, diag bigint, is_admin boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_check();
  return query
  select p.id, p.username::text, p.display_name, p.created_at, u.last_sign_in_at,
    (select count(*) from public.rides r where r.owner_id = p.id),
    (select coalesce(sum(r.distance_m), 0) / 1000 from public.rides r where r.owner_id = p.id),
    (select count(*) from public.group_members m where m.user_id = p.id),
    (select count(*) from public.diag_uploads d where d.user_id = p.id),
    exists (select 1 from public.admins a where a.user_id = p.id)
  from public.profiles p left join auth.users u on u.id = p.id
  where coalesce(q, '') = '' or p.username::text ilike '%' || q || '%' or p.display_name ilike '%' || q || '%'
  order by coalesce(u.last_sign_in_at, p.created_at) desc
  limit least(greatest(coalesce(lim, 100), 1), 500);
end $$;

-- Ultimi giri di tutti (senza traccia).
create or replace function public.admin_rides(lim integer default 50)
returns table (id uuid, title text, username text, started_at timestamptz, duration_s integer,
               distance_m double precision, max_speed double precision, max_lean_left double precision,
               max_lean_right double precision, visibility text, group_name text, points integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_check();
  return query
  select r.id, r.title, p.username::text, r.started_at, r.duration_s, r.distance_m, r.max_speed,
    r.max_lean_left, r.max_lean_right, r.visibility, g.name, r.points
  from public.rides r join public.profiles p on p.id = r.owner_id
  left join public.groups g on g.id = r.group_id
  order by r.started_at desc
  limit least(greatest(coalesce(lim, 50), 1), 500);
end $$;

-- Registrazioni diagnostiche ricevute e ultimi allarmi.
create or replace function public.admin_diag()
returns table (id uuid, username text, title text, started_at timestamptz, duration_s integer,
               bytes integer, parts integer, got integer, gz boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_check();
  return query
  select d.id, p.username::text, d.title, d.started_at, d.duration_s, d.bytes, d.parts,
    (select count(*)::integer from public.diag_parts x where x.upload_id = d.id), d.gz, d.created_at
  from public.diag_uploads d join public.profiles p on p.id = d.user_id
  order by d.created_at desc limit 100;
end $$;

create or replace function public.admin_diag_part(upload uuid, part integer) returns text
language plpgsql stable security definer set search_path = '' as $$
declare r text;
begin
  perform public.admin_check();
  select data into r from public.diag_parts where upload_id = upload and seq = part;
  return r;
end $$;

create or replace function public.admin_alerts()
returns table (id uuid, username text, status text, created_at timestamptz, session_name text,
               lat double precision, lon double precision)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_check();
  return query
  select a.id, p.username::text, a.status, a.created_at, s.name, a.lat, a.lon
  from public.alerts a join public.profiles p on p.id = a.user_id
  left join public.group_sessions s on s.id = a.session_id
  order by a.created_at desc limit 50;
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_overview()', 'admin_users(text, integer)', 'admin_rides(integer)',
    'admin_diag()', 'admin_diag_part(uuid, integer)', 'admin_alerts()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
