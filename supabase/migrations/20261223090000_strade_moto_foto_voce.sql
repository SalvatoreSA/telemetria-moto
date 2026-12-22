-- Strade belle, percorsi, mappa e riepilogo dei propri giri, aspetto della moto, foto e voce fra i piloti.
-- Le strade belle stanno in file statici (data/strade/, calcolati da OpenStreetMap): qui c'è solo ciò che
-- fanno le persone, cioè i giri passati su quelle strade e i giudizi.

-- ------------------------------------------------------------ giri: riassunto per mappe e riepiloghi
alter table public.rides
  add column if not exists sketch text check (char_length(sketch) <= 80000),      -- traccia leggera con la piega (js/sketch.js)
  add column if not exists curves integer check (curves >= 0),                      -- curve oltre 12 gradi
  add column if not exists score numeric(3,1) check (score between 0 and 10),       -- voto medio delle curve
  add column if not exists lean_typ numeric(4,1) check (lean_typ between 0 and 90), -- piega tipica (mediana delle curve)
  add column if not exists weather jsonb check (pg_column_size(weather) < 2000),    -- meteo alla partenza (Open-Meteo)
  add column if not exists roads_v smallint;                                        -- strade belle già cercate in questo giro

-- ------------------------------------------------------------ moto: tipo, colore, gomma
alter table public.bikes
  add column if not exists kind text not null default 'naked'
    check (kind in ('naked', 'sport', 'touring', 'adventure', 'cruiser', 'classic', 'motard', 'scooter')),
  add column if not exists color text not null default '#d7dade' check (color ~ '^#[0-9a-f]{6}$'),
  add column if not exists tyre_w smallint check (tyre_w between 80 and 330);       -- larghezza gomma dietro, mm

-- Le moto sono private, ma chi può vedere un giro ne vede la forma nel replay: solo tipo e colore,
-- mai nome e chilometri. Campo calcolato della riga del giro: vale il permesso di vedere quel giro.
create or replace function public.bike_look(r public.rides) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', b.kind, 'color', b.color) from public.bikes b where b.id = r.bike_id
$$;
revoke execute on function public.bike_look(public.rides) from public;
grant execute on function public.bike_look(public.rides) to anon, authenticated;

create or replace function public.my_garage() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(x.j order by x.last_ride desc nulls last, x.created_at), '[]'::jsonb) from (
    select b.created_at, r.last_ride, jsonb_build_object(
      'id', b.id, 'name', b.name, 'kind', b.kind, 'color', b.color, 'tyre_w', b.tyre_w, 'odo_km', b.odo_km, 'odo_at', b.odo_at,
      'km', b.odo_km + coalesce(r.since_m, 0) / 1000.0,
      'rides', coalesce(r.n, 0), 'rides_m', coalesce(r.tot_m, 0), 'last_ride', r.last_ride,
      'max_lean_left', r.ll, 'max_lean_right', r.lr,
      'services', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at) from public.bike_services s where s.bike_id = b.id), '[]'::jsonb)
    ) as j
    from public.bikes b
    left join lateral (
      select count(*) as n, sum(t.distance_m) as tot_m, sum(t.distance_m) filter (where t.started_at >= b.odo_at) as since_m,
        max(t.started_at) as last_ride, max(t.max_lean_left) as ll, max(t.max_lean_right) as lr
      from public.rides t where t.bike_id = b.id and t.owner_id = b.owner_id
    ) r on true
    where b.owner_id = (select auth.uid())
  ) x
$$;
revoke execute on function public.my_garage() from public, anon;
grant execute on function public.my_garage() to authenticated;

-- ------------------------------------------------------------ strade belle: giri passati di lì e giudizi
create table if not exists public.road_rides (
  road_id text not null check (char_length(road_id) between 3 and 16),
  ride_id uuid not null references public.rides (id) on delete cascade,
  dir smallint not null default 1 check (dir in (-1, 1)),        -- verso: 1 come nel catalogo
  curves integer not null default 0,
  lean numeric(4,1) not null default 0,                          -- piega tipica nelle curve di quel tratto
  lean_max numeric(4,1) not null default 0,
  score numeric(3,1),                                            -- voto medio delle curve del tratto
  primary key (road_id, ride_id)
);
create index if not exists road_rides_ride on public.road_rides (ride_id);
alter table public.road_rides enable row level security;
drop policy if exists road_rides_vede on public.road_rides;
create policy road_rides_vede on public.road_rides for select to authenticated
  using (exists (select 1 from public.rides r where r.id = ride_id and (r.owner_id = (select auth.uid()) or r.visibility = 'public')));
drop policy if exists road_rides_scrive on public.road_rides;
create policy road_rides_scrive on public.road_rides for insert to authenticated
  with check (exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = (select auth.uid())));
drop policy if exists road_rides_aggiorna on public.road_rides;
create policy road_rides_aggiorna on public.road_rides for update to authenticated
  using (exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = (select auth.uid())));
drop policy if exists road_rides_toglie on public.road_rides;
create policy road_rides_toglie on public.road_rides for delete to authenticated
  using (exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = (select auth.uid())));

create table if not exists public.road_reviews (
  road_id text not null check (char_length(road_id) between 3 and 16),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  asphalt smallint check (asphalt between 1 and 3),   -- 1 rovinato, 2 così così, 3 buono
  traffic smallint check (traffic between 1 and 3),   -- 1 tanto, 2 un po', 3 libera
  -- dove sta e come si chiama: se il catalogo si rifà e gli id cambiano, il giudizio si ritrova
  name text check (char_length(name) <= 120), lat double precision, lon double precision,
  updated_at timestamptz not null default now(),
  primary key (road_id, user_id),
  check (asphalt is not null or traffic is not null)
);
alter table public.road_reviews enable row level security;
drop policy if exists road_reviews_mie on public.road_reviews;
create policy road_reviews_mie on public.road_reviews for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.road_rides, public.road_reviews from anon;
grant select, insert, update, delete on public.road_rides, public.road_reviews to authenticated;

-- Numeri delle strade chieste (al massimo 100): medie dei soli giri pubblici, giudizi di tutti senza
-- dire di chi, e in più i propri giri e il proprio giudizio.
create or replace function public.roads_info(ids text[]) returns table (
  road_id text, riders integer, rides integer, lean numeric, score numeric,
  asphalt numeric, traffic numeric, reviews integer,
  my_rides integer, my_lean numeric, my_lean_max numeric, my_score numeric, my_last timestamptz, my_asphalt smallint, my_traffic smallint)
language sql stable security definer set search_path = '' as $$
  with want as (select distinct unnest(ids[1:100]) as id)
  select w.id, coalesce(p.riders, 0)::int, coalesce(p.rides, 0)::int, round(p.lean, 1), round(p.score, 1),
    round(v.asphalt, 2), round(v.traffic, 2), coalesce(v.n, 0)::int,
    coalesce(m.n, 0)::int, m.lean, m.lean_max, m.score, m.last, mv.asphalt, mv.traffic
  from want w
  left join lateral (select count(distinct r.owner_id) riders, count(*) rides, avg(x.lean) lean, avg(x.score) score
    from public.road_rides x join public.rides r on r.id = x.ride_id where x.road_id = w.id and r.visibility = 'public') p on true
  left join lateral (select count(*) n, avg(x.asphalt) asphalt, avg(x.traffic) traffic from public.road_reviews x where x.road_id = w.id) v on true
  left join lateral (select count(*) n, max(x.lean) lean, max(x.lean_max) lean_max, max(x.score) score, max(r.started_at) last
    from public.road_rides x join public.rides r on r.id = x.ride_id where x.road_id = w.id and r.owner_id = auth.uid()) m on true
  left join public.road_reviews mv on mv.road_id = w.id and mv.user_id = auth.uid()
$$;
revoke execute on function public.roads_info(text[]) from public;
grant execute on function public.roads_info(text[]) to anon, authenticated;

-- ------------------------------------------------------------ Esplora: giri pubblici sulla mappa
-- In più la traccia leggera, le curve e il voto; ordine «più curve» (al chilometro); via l'ordine per
-- velocità (una classifica di velocità su strada spinge a correre: chi lo chiede ha i più recenti).
drop function if exists public.search_public_rides(text, double precision, double precision, double precision, double precision, double precision, timestamptz, text, integer, integer);
create function public.search_public_rides(
  q text default null, near_lat double precision default null, near_lon double precision default null,
  radius_km double precision default null, min_km double precision default null, max_km double precision default null,
  since timestamptz default null, sort text default 'recent', lim integer default 30, off integer default 0)
returns table (id uuid, title text, place text, owner_name text, started_at timestamptz, duration_s integer, distance_m double precision,
  max_speed double precision, avg_speed double precision, max_lean double precision, max_g_lat double precision,
  start_lat double precision, start_lon double precision, km_away double precision,
  max_lean_left double precision, max_lean_right double precision, curves integer, score numeric, sketch text)
language sql stable security definer set search_path = '' as $$
  with base as (
    select r.*, p.display_name as owner_name, greatest(r.max_lean_left, r.max_lean_right) as max_lean,
      case when near_lat is null or r.start_lat is null then null else
        6371 * 2 * asin(sqrt(power(sin(radians(r.start_lat - near_lat) / 2), 2) +
          cos(radians(near_lat)) * cos(radians(r.start_lat)) * power(sin(radians(r.start_lon - near_lon) / 2), 2))) end as km_away
    from public.rides r join public.profiles p on p.id = r.owner_id
    where r.visibility = 'public'
  )
  select id, title, place, owner_name, started_at, duration_s, distance_m, max_speed, avg_speed, max_lean, max_g_lat,
    start_lat, start_lon, km_away, max_lean_left, max_lean_right, curves, score, sketch
  from base
  where (q is null or q = '' or title ilike '%' || q || '%' or place ilike '%' || q || '%' or owner_name ilike '%' || q || '%')
    and (radius_km is null or km_away <= radius_km)
    and (min_km is null or distance_m >= min_km * 1000)
    and (max_km is null or distance_m <= max_km * 1000)
    and (since is null or started_at >= since)
  order by
    case when sort = 'curves' and distance_m >= 2000 then curves / (distance_m / 1000) end desc nulls last,
    case when sort = 'lean' then max_lean end desc nulls last,
    case when sort = 'distance' then distance_m end desc nulls last,
    case when sort = 'near' then km_away end asc nulls last,
    started_at desc
  limit least(greatest(lim, 1), 100) offset greatest(off, 0);
$$;
revoke execute on function public.search_public_rides(text, double precision, double precision, double precision, double precision, double precision, timestamptz, text, integer, integer) from public, anon;
grant execute on function public.search_public_rides(text, double precision, double precision, double precision, double precision, double precision, timestamptz, text, integer, integer) to authenticated;

-- ------------------------------------------------------------ foto lungo il giro
create table if not exists public.ride_photos (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  path text not null unique check (char_length(path) <= 200),      -- file nel contenitore "foto": utente/giro/id.jpg
  t_ms integer check (t_ms >= 0),                                  -- istante del giro (ms dall'inizio)
  lat double precision, lon double precision,
  w integer, h integer,
  created_at timestamptz not null default now()
);
create index if not exists ride_photos_ride on public.ride_photos (ride_id);
alter table public.ride_photos enable row level security;
drop policy if exists ride_photos_vede on public.ride_photos;
create policy ride_photos_vede on public.ride_photos for select to anon, authenticated using (public.can_view_ride(ride_id));
drop policy if exists ride_photos_scrive on public.ride_photos;
create policy ride_photos_scrive on public.ride_photos for insert to authenticated
  with check (owner_id = (select auth.uid()) and path like (select auth.uid())::text || '/' || ride_id::text || '/%'
    and exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = (select auth.uid())));
drop policy if exists ride_photos_toglie on public.ride_photos;
create policy ride_photos_toglie on public.ride_photos for delete to authenticated using (owner_id = (select auth.uid()));
revoke all on public.ride_photos from anon, authenticated;
grant select on public.ride_photos to anon, authenticated;
grant insert, delete on public.ride_photos to authenticated;

create or replace function public.check_photo_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.ride_photos p where p.ride_id = new.ride_id) >= 12 then raise exception 'too_many_photos'; end if;
  return new;
end $$;
revoke execute on function public.check_photo_limit() from public, anon, authenticated;
drop trigger if exists check_photo_limit on public.ride_photos;
create trigger check_photo_limit before insert on public.ride_photos for each row execute function public.check_photo_limit();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('foto', 'foto', false, 1500000, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = 1500000, allowed_mime_types = array['image/jpeg'];

-- Chi vede il giro vede le sue foto. Con il solo link del giro si apre una foto di cui si conosce il
-- nome (lo dà get_shared_ride), ma non si può chiedere l'elenco dei file.
create or replace function public.can_view_photo(file text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ride_photos p join public.rides r on r.id = p.ride_id
    where p.path = file and (public.can_view_ride(r.id)
      or (r.link_shared and coalesce(storage.operation(), 'list') not ilike '%list%')))
$$;
revoke execute on function public.can_view_photo(text) from public;
grant execute on function public.can_view_photo(text) to anon, authenticated;
drop policy if exists "foto: vede" on storage.objects;
create policy "foto: vede" on storage.objects for select to anon, authenticated
  using (bucket_id = 'foto' and public.can_view_photo(name));
drop policy if exists "foto: carica" on storage.objects;
create policy "foto: carica" on storage.objects for insert to authenticated
  with check (bucket_id = 'foto' and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.rides r where r.id::text = (storage.foldername(name))[2] and r.owner_id = (select auth.uid())));
drop policy if exists "foto: toglie" on storage.objects;
create policy "foto: toglie" on storage.objects for delete to authenticated
  using (bucket_id = 'foto' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- per cancellare un file serve anche poterlo vedere: le proprie foto sempre, anche rimaste senza riga
drop policy if exists "foto: vede le proprie" on storage.objects;
create policy "foto: vede le proprie" on storage.objects for select to authenticated
  using (bucket_id = 'foto' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- il giro condiviso col link porta anche l'aspetto della moto e le foto
create or replace function public.get_shared_ride(token uuid) returns table (ride jsonb, track jsonb, owner_name text)
language sql stable security definer set search_path = '' as $$
  select (to_jsonb(r) - 'share_token') || jsonb_build_object('bike_look', public.bike_look(r),
      'photos', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'path', f.path, 't_ms', f.t_ms, 'lat', f.lat, 'lon', f.lon, 'w', f.w, 'h', f.h) order by f.t_ms)
        from public.ride_photos f where f.ride_id = r.id), '[]'::jsonb)),
    t.data, p.display_name
  from public.rides r
  join public.profiles p on p.id = r.owner_id
  left join public.ride_tracks t on t.ride_id = r.id
  where r.share_token = token and (r.link_shared or r.visibility = 'public');
$$;

-- ------------------------------------------------------------ voce fra i piloti
-- Canale Realtime privato "voce:<uscita>": ci entra solo chi fa parte del gruppo, finché l'uscita è in
-- corso. L'audio passa da telefono a telefono; qui passano gli accordi per collegarsi e, se il
-- collegamento diretto non riesce, i pacchetti audio. Non si salva niente.
create or replace function public.can_join_voice(topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare sid uuid;
begin
  if topic !~ '^voce:[0-9a-f-]{36}$' then return false; end if;
  sid := substring(topic from 6)::uuid;
  return exists (select 1 from public.group_sessions s join public.group_members m on m.group_id = s.group_id and m.user_id = auth.uid()
    where s.id = sid and s.ended_at is null);
exception when others then return false;
end $$;
revoke execute on function public.can_join_voice(text) from public, anon;
grant execute on function public.can_join_voice(text) to authenticated;
drop policy if exists "voce: ascolta" on realtime.messages;
create policy "voce: ascolta" on realtime.messages for select to authenticated
  using ((select realtime.topic()) like 'voce:%' and public.can_join_voice((select realtime.topic())));
drop policy if exists "voce: parla" on realtime.messages;
create policy "voce: parla" on realtime.messages for insert to authenticated
  with check ((select realtime.topic()) like 'voce:%' and public.can_join_voice((select realtime.topic())));
