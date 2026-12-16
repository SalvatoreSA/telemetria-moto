-- Analisi AI dei giri: una per giro (dentro il dettaglio del giro) e una cumulativa per persona
-- (in homepage). Le scrive solo la funzione edge `coach` (service role); il proprietario le legge
-- e le può cancellare. `input` è quanto è stato inviato al modello (solo numeri, niente posizione).

create table public.ai_analyses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('ride', 'history')),
  ride_id uuid references public.rides (id) on delete cascade,
  rides_count integer not null default 0,     -- per 'history': quanti giri c'erano
  last_ride_at timestamptz,                   -- per 'history': il giro più recente considerato
  model text not null,
  input jsonb not null,
  text text not null check (char_length(text) <= 12000),
  created_at timestamptz not null default now(),
  check ((kind = 'ride') = (ride_id is not null))
);
create unique index ai_analyses_ride_uq on public.ai_analyses (ride_id) where kind = 'ride';
create unique index ai_analyses_history_uq on public.ai_analyses (owner_id) where kind = 'history';
create index ai_analyses_owner_idx on public.ai_analyses (owner_id, created_at desc);

alter table public.ai_analyses enable row level security;
create policy "analisi proprie" on public.ai_analyses for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "cancella analisi" on public.ai_analyses for delete to authenticated
  using (owner_id = (select auth.uid()));
