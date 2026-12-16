-- Registrazioni diagnostiche inviate per l'analisi: i dati grezzi dei sensori di un giro,
-- compressi e spezzati in parti (testo base64 di circa 1 MB ciascuna).
-- Le vede e le cancella solo chi le ha inviate; le legge per l'analisi chi gestisce il progetto
-- (con l'accesso al database). Si tengono le ultime 5 per persona.

create table public.diag_uploads (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  ride_id uuid,                -- il giro a cui si riferisce (può non essere ancora caricato)
  title text check (char_length(title) <= 100),
  started_at timestamptz,
  duration_s integer,
  bytes integer not null check (bytes between 1 and 60000000),
  parts integer not null check (parts between 1 and 80),
  gz boolean not null default true,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index diag_uploads_user_idx on public.diag_uploads (user_id, created_at desc);

create table public.diag_parts (
  upload_id uuid not null references public.diag_uploads (id) on delete cascade,
  seq integer not null check (seq >= 0 and seq < 80),
  data text not null check (char_length(data) <= 1100000),
  primary key (upload_id, seq)
);

alter table public.diag_uploads enable row level security;
alter table public.diag_parts enable row level security;

create policy "diagnostica propria" on public.diag_uploads for select to authenticated
  using (user_id = (select auth.uid()));
create policy "invia diagnostica" on public.diag_uploads for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "cancella diagnostica" on public.diag_uploads for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "parti proprie" on public.diag_parts for select to authenticated
  using (exists (select 1 from public.diag_uploads u where u.id = upload_id and u.user_id = (select auth.uid())));
create policy "invia parti" on public.diag_parts for insert to authenticated
  with check (exists (select 1 from public.diag_uploads u where u.id = upload_id and u.user_id = (select auth.uid())));

-- solo le ultime 5 per persona: all'invio di una nuova si cancellano le più vecchie
create function public.diag_keep_last()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.diag_uploads
  where user_id = new.user_id and id in (
    select id from public.diag_uploads where user_id = new.user_id
    order by created_at desc offset 4);
  return new;
end $$;
revoke execute on function public.diag_keep_last() from public, anon, authenticated;
create trigger diag_keep_last before insert on public.diag_uploads
  for each row execute function public.diag_keep_last();
