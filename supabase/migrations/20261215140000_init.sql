-- Piega: schema iniziale
-- Profili, gruppi, inviti, uscite di gruppo, giri e tracce, condivisioni,
-- posizione live, allarmi caduta, notifiche e iscrizioni push.

create extension if not exists citext with schema extensions;

-- ---------------------------------------------------------------- profili
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username extensions.citext not null unique
    check (username ~ '^[A-Za-z0-9_.-]{3,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at timestamptz not null default now()
);

-- Il profilo nasce con l'utente: il nome utente arriva dai metadati della registrazione.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)),
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''),
             new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1))
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- gruppi
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  invite_code text not null unique
    default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id);

create function public.is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members
                 where group_id = gid and user_id = auth.uid());
$$;

create function public.is_group_owner(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.groups where id = gid and owner_id = auth.uid());
$$;

-- Chi crea il gruppo ne diventa proprietario e membro.
create function public.handle_new_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.group_members (group_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end $$;

create trigger on_group_created after insert on public.groups
  for each row execute function public.handle_new_group();

create table public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  inviter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  invitee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (group_id, invitee_id)
);
create index group_invites_invitee_idx on public.group_invites (invitee_id);

-- Entrare con codice o link.
create function public.join_group(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select id into gid from public.groups where invite_code = upper(trim(code));
  if gid is null then raise exception 'invalid_code'; end if;
  insert into public.group_members (group_id, user_id) values (gid, auth.uid())
    on conflict do nothing;
  update public.group_invites set status = 'accepted'
    where group_id = gid and invitee_id = auth.uid();
  return gid;
end $$;

-- Rispondere a un invito ricevuto come notifica.
create function public.answer_invite(invite uuid, accept boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.group_invites;
begin
  select * into inv from public.group_invites
    where id = invite and invitee_id = auth.uid() and status = 'pending';
  if inv.id is null then raise exception 'invite_not_found'; end if;
  update public.group_invites set status = case when accept then 'accepted' else 'declined' end
    where id = invite;
  if accept then
    insert into public.group_members (group_id, user_id) values (inv.group_id, auth.uid())
      on conflict do nothing;
  end if;
  return inv.group_id;
end $$;

-- Anteprima di un gruppo dal codice, prima di entrare.
create function public.group_preview(code text)
returns table (id uuid, name text, members bigint)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, (select count(*) from public.group_members m where m.group_id = g.id)
  from public.groups g where g.invite_code = upper(trim(code));
$$;

-- ---------------------------------------------------------------- uscite di gruppo
create table public.group_sessions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  started_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index group_sessions_group_idx on public.group_sessions (group_id, started_at desc);

create function public.session_group(sid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select group_id from public.group_sessions where id = sid;
$$;

-- ---------------------------------------------------------------- giri
create table public.rides (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  group_id uuid references public.groups (id) on delete set null,
  session_id uuid references public.group_sessions (id) on delete set null,
  title text not null default 'Giro' check (char_length(title) between 1 and 100),
  place text,
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  share_token uuid not null default gen_random_uuid() unique,
  link_shared boolean not null default false,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  duration_s integer not null default 0,
  moving_s integer not null default 0,
  distance_m double precision not null default 0,
  max_speed double precision not null default 0,   -- km/h
  avg_speed double precision not null default 0,   -- km/h in movimento
  max_lean_left double precision not null default 0,  -- gradi
  max_lean_right double precision not null default 0,
  max_g_lat double precision not null default 0,
  max_g_brake double precision not null default 0,
  max_g_accel double precision not null default 0,
  start_lat double precision,
  start_lon double precision,
  min_lat double precision, max_lat double precision,
  min_lon double precision, max_lon double precision,
  points integer not null default 0,
  created_at timestamptz not null default now(),
  check (session_id is null or group_id is not null)
);
create index rides_owner_idx on public.rides (owner_id, started_at desc);
create index rides_group_idx on public.rides (group_id, started_at desc);
create index rides_session_idx on public.rides (session_id);
create index rides_public_idx on public.rides (started_at desc) where visibility = 'public';

-- La traccia è separata dal riepilogo: elenchi e ricerche restano leggeri.
create table public.ride_tracks (
  ride_id uuid primary key references public.rides (id) on delete cascade,
  format smallint not null default 1,
  data jsonb not null
);

create table public.ride_shares (
  ride_id uuid not null references public.rides (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (ride_id, user_id)
);
create index ride_shares_user_idx on public.ride_shares (user_id);

create function public.can_view_ride(rid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.rides r
    where r.id = rid and (
      r.owner_id = auth.uid()
      or r.visibility = 'public'
      or (r.group_id is not null and exists (select 1 from public.group_members m
            where m.group_id = r.group_id and m.user_id = auth.uid()))
      or exists (select 1 from public.ride_shares s where s.ride_id = r.id and s.user_id = auth.uid())
    ));
$$;

-- Un giro di gruppo deve appartenere a un gruppo di cui si fa parte.
create function public.check_ride_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.group_id is not null and not exists (
       select 1 from public.group_members where group_id = new.group_id and user_id = new.owner_id) then
    raise exception 'not_group_member';
  end if;
  if new.session_id is not null and
     (select group_id from public.group_sessions where id = new.session_id) is distinct from new.group_id then
    raise exception 'session_group_mismatch';
  end if;
  return new;
end $$;

create trigger rides_check_group before insert or update of group_id, session_id on public.rides
  for each row execute function public.check_ride_group();

-- Giro aperto con il link di condivisione, anche senza account.
create function public.get_shared_ride(token uuid)
returns table (ride jsonb, track jsonb, owner_name text)
language sql stable security definer set search_path = '' as $$
  select to_jsonb(r) - 'share_token', t.data, p.display_name
  from public.rides r
  join public.profiles p on p.id = r.owner_id
  left join public.ride_tracks t on t.ride_id = r.id
  where r.share_token = token and (r.link_shared or r.visibility = 'public');
$$;

-- Ricerca nei giri pubblici, con filtri e ordinamento.
create function public.search_public_rides(
  q text default null,
  near_lat double precision default null,
  near_lon double precision default null,
  radius_km double precision default null,
  min_km double precision default null,
  max_km double precision default null,
  since timestamptz default null,
  sort text default 'recent',
  lim integer default 30,
  off integer default 0
)
returns table (
  id uuid, title text, place text, owner_name text, started_at timestamptz,
  duration_s integer, distance_m double precision, max_speed double precision,
  avg_speed double precision, max_lean double precision, max_g_lat double precision,
  start_lat double precision, start_lon double precision, km_away double precision
)
language sql stable security definer set search_path = '' as $$
  with base as (
    select r.*, p.display_name as owner_name,
      greatest(r.max_lean_left, r.max_lean_right) as max_lean,
      case when near_lat is null or r.start_lat is null then null else
        6371 * 2 * asin(sqrt(power(sin(radians(r.start_lat - near_lat) / 2), 2) +
          cos(radians(near_lat)) * cos(radians(r.start_lat)) *
          power(sin(radians(r.start_lon - near_lon) / 2), 2))) end as km_away
    from public.rides r join public.profiles p on p.id = r.owner_id
    where r.visibility = 'public'
  )
  select id, title, place, owner_name, started_at, duration_s, distance_m, max_speed,
         avg_speed, max_lean, max_g_lat, start_lat, start_lon, km_away
  from base
  where (q is null or q = '' or title ilike '%' || q || '%' or place ilike '%' || q || '%'
         or owner_name ilike '%' || q || '%')
    and (radius_km is null or km_away <= radius_km)
    and (min_km is null or distance_m >= min_km * 1000)
    and (max_km is null or distance_m <= max_km * 1000)
    and (since is null or started_at >= since)
  order by
    case when sort = 'speed' then max_speed end desc nulls last,
    case when sort = 'lean' then max_lean end desc nulls last,
    case when sort = 'distance' then distance_m end desc nulls last,
    case when sort = 'near' then km_away end asc nulls last,
    started_at desc
  limit least(greatest(lim, 1), 100) offset greatest(off, 0);
$$;

-- ---------------------------------------------------------------- posizione live
create table public.live_positions (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  session_id uuid references public.group_sessions (id) on delete set null,
  follow_token uuid,
  active boolean not null default true,
  lat double precision not null,
  lon double precision not null,
  speed double precision,
  heading double precision,
  updated_at timestamptz not null default now()
);
create index live_positions_session_idx on public.live_positions (session_id);
create unique index live_positions_follow_idx on public.live_positions (follow_token)
  where follow_token is not null;

-- Seguire un amico in solitaria con il suo link, anche senza account.
create function public.get_follow_position(token uuid)
returns table (display_name text, lat double precision, lon double precision,
               speed double precision, heading double precision, active boolean,
               updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.display_name, l.lat, l.lon, l.speed, l.heading, l.active, l.updated_at
  from public.live_positions l join public.profiles p on p.id = l.user_id
  where l.follow_token = token;
$$;

-- ---------------------------------------------------------------- allarmi caduta
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  session_id uuid references public.group_sessions (id) on delete set null,
  ride_share_token uuid,
  lat double precision,
  lon double precision,
  status text not null default 'sent' check (status in ('sent', 'resolved')),
  created_at timestamptz not null default now()
);
create index alerts_session_idx on public.alerts (session_id, created_at desc);

-- ---------------------------------------------------------------- notifiche
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('invite', 'alert', 'session', 'share')),
  title text not null,
  body text not null default '',
  url text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ================================================================ sicurezza (RLS)
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invites enable row level security;
alter table public.group_sessions enable row level security;
alter table public.rides enable row level security;
alter table public.ride_tracks enable row level security;
alter table public.ride_shares enable row level security;
alter table public.live_positions enable row level security;
alter table public.alerts enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;

-- profili: i nomi sono visibili a chi è registrato, ognuno modifica il proprio
create policy "profili leggibili" on public.profiles for select to authenticated using (true);
create policy "profilo proprio" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- gruppi
create policy "gruppi dei membri" on public.groups for select to authenticated
  using (public.is_group_member(id));
create policy "crea gruppo" on public.groups for insert to authenticated
  with check (owner_id = auth.uid());
create policy "proprietario modifica" on public.groups for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "proprietario elimina" on public.groups for delete to authenticated
  using (owner_id = auth.uid());

create policy "membri visibili ai membri" on public.group_members for select to authenticated
  using (public.is_group_member(group_id));
create policy "esci o rimuovi" on public.group_members for delete to authenticated
  using ((user_id = auth.uid() and role <> 'owner') or (public.is_group_owner(group_id) and role <> 'owner'));

create policy "inviti visibili" on public.group_invites for select to authenticated
  using (invitee_id = auth.uid() or public.is_group_member(group_id));
create policy "membri invitano" on public.group_invites for insert to authenticated
  with check (inviter_id = auth.uid() and public.is_group_member(group_id));
create policy "chi invita annulla" on public.group_invites for delete to authenticated
  using (inviter_id = auth.uid() or invitee_id = auth.uid() or public.is_group_owner(group_id));

-- uscite di gruppo
create policy "uscite visibili ai membri" on public.group_sessions for select to authenticated
  using (public.is_group_member(group_id));
create policy "membri avviano uscite" on public.group_sessions for insert to authenticated
  with check (started_by = auth.uid() and public.is_group_member(group_id));
create policy "membri chiudono uscite" on public.group_sessions for update to authenticated
  using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));
create policy "chi l'ha avviata elimina" on public.group_sessions for delete to authenticated
  using (started_by = auth.uid() or public.is_group_owner(group_id));

-- giri
create policy "giri visibili" on public.rides for select to authenticated
  using (public.can_view_ride(id));
create policy "giri pubblici a tutti" on public.rides for select to anon
  using (visibility = 'public');
create policy "crea giro" on public.rides for insert to authenticated
  with check (owner_id = auth.uid());
create policy "modifica giro" on public.rides for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "elimina giro" on public.rides for delete to authenticated
  using (owner_id = auth.uid());

create policy "tracce visibili" on public.ride_tracks for select to authenticated
  using (public.can_view_ride(ride_id));
create policy "tracce pubbliche" on public.ride_tracks for select to anon
  using (exists (select 1 from public.rides r where r.id = ride_id and r.visibility = 'public'));
create policy "scrive traccia" on public.ride_tracks for insert to authenticated
  with check (exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = auth.uid()));
create policy "aggiorna traccia" on public.ride_tracks for update to authenticated
  using (exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = auth.uid()));

create policy "condivisioni visibili" on public.ride_shares for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = auth.uid()));
create policy "condivide il proprietario" on public.ride_shares for insert to authenticated
  with check (exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = auth.uid()));
create policy "toglie condivisione" on public.ride_shares for delete to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = auth.uid()));

-- posizione live: la propria, e quella dei compagni durante un'uscita di gruppo
create policy "posizioni visibili" on public.live_positions for select to authenticated
  using (user_id = auth.uid() or (session_id is not null and active
         and public.is_group_member(public.session_group(session_id))));
create policy "scrive posizione" on public.live_positions for insert to authenticated
  with check (user_id = auth.uid() and (session_id is null or public.is_group_member(public.session_group(session_id))));
create policy "aggiorna posizione" on public.live_positions for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and (session_id is null or public.is_group_member(public.session_group(session_id))));
create policy "cancella posizione" on public.live_positions for delete to authenticated
  using (user_id = auth.uid());

-- allarmi
create policy "allarmi visibili" on public.alerts for select to authenticated
  using (user_id = auth.uid() or (session_id is not null
         and public.is_group_member(public.session_group(session_id))));
create policy "lancia allarme" on public.alerts for insert to authenticated
  with check (user_id = auth.uid() and (session_id is null or public.is_group_member(public.session_group(session_id))));
create policy "chiude allarme" on public.alerts for update to authenticated
  using (user_id = auth.uid() or (session_id is not null
         and public.is_group_member(public.session_group(session_id))));

-- notifiche: le scrive solo il server
create policy "notifiche proprie" on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy "segna lette" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "cancella notifiche" on public.notifications for delete to authenticated
  using (user_id = auth.uid());

create policy "iscrizioni push proprie" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ================================================================ permessi funzioni
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_new_group() from public, anon, authenticated;
revoke execute on function public.check_ride_group() from public, anon, authenticated;
revoke execute on function public.join_group(text) from public, anon;
revoke execute on function public.answer_invite(uuid, boolean) from public, anon;
revoke execute on function public.group_preview(text) from public, anon;
grant execute on function public.get_shared_ride(uuid) to anon, authenticated;
grant execute on function public.get_follow_position(uuid) to anon, authenticated;
grant execute on function public.search_public_rides(text, double precision, double precision,
  double precision, double precision, double precision, timestamptz, text, integer, integer) to anon, authenticated;

-- ================================================================ realtime
alter publication supabase_realtime add table public.live_positions;
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.alerts;
alter publication supabase_realtime add table public.group_sessions;
