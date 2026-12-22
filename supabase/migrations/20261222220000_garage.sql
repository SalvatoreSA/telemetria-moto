-- Garage: le moto di ognuno, i chilometri che crescono coi giri e le scadenze (tagliando, gomme, catena…).
-- Privato: ognuno vede solo le proprie moto. Un giro può essere legato a una moto (rides.bike_id).

create table if not exists public.bikes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  -- contachilometri letto dal proprietario e quando: da lì in poi si sommano i giri registrati
  odo_km numeric(8,1) not null default 0 check (odo_km between 0 and 999999),
  odo_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists bikes_owner on public.bikes (owner_id);

create table if not exists public.bike_services (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid not null references public.bikes (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  every_km integer check (every_km between 100 and 200000),
  every_months integer check (every_months between 1 and 120),
  last_km numeric(8,1) not null default 0 check (last_km between 0 and 999999),
  last_on date not null default current_date,
  created_at timestamptz not null default now(),
  check (every_km is not null or every_months is not null)
);
create index if not exists bike_services_bike on public.bike_services (bike_id);

alter table public.rides add column if not exists bike_id uuid references public.bikes (id) on delete set null;
create index if not exists rides_bike on public.rides (bike_id) where bike_id is not null;

alter table public.bikes enable row level security;
alter table public.bike_services enable row level security;

drop policy if exists bikes_own on public.bikes;
create policy bikes_own on public.bikes for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists bike_services_own on public.bike_services;
create policy bike_services_own on public.bike_services for all to authenticated
  using (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = (select auth.uid())));

revoke all on public.bikes, public.bike_services from anon;
grant select, insert, update, delete on public.bikes, public.bike_services to authenticated;

-- un giro si lega solo a una moto propria (la chiave esterna da sola accetterebbe quella di un altro)
create or replace function public.check_ride_bike() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bike_id is not null and not exists (select 1 from public.bikes b where b.id = new.bike_id and b.owner_id = new.owner_id) then
    new.bike_id := null;
  end if;
  return new;
end $$;
revoke execute on function public.check_ride_bike() from public, anon, authenticated;
drop trigger if exists check_ride_bike on public.rides;
create trigger check_ride_bike before insert or update of bike_id, owner_id on public.rides
  for each row when (new.bike_id is not null) execute function public.check_ride_bike();

-- il garage in una chiamata: chilometri di adesso, numeri dei giri, scadenze
create or replace function public.my_garage() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(x.j order by x.last_ride desc nulls last, x.created_at), '[]'::jsonb) from (
    select b.created_at, r.last_ride, jsonb_build_object(
      'id', b.id, 'name', b.name, 'odo_km', b.odo_km, 'odo_at', b.odo_at,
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
