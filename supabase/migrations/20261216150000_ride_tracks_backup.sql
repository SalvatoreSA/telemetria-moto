-- Copia di sicurezza di traccia e riga di un giro prima di ricalcolarlo dai dati diagnostici
-- (per esempio dopo una correzione della fusione dei sensori). Solo amministrazione: nessuna
-- policy, nessun accesso dall'app.
create table if not exists public.ride_tracks_backup (
  ride_id uuid not null, data jsonb not null, ride jsonb not null, reason text, saved_at timestamptz not null default now());
alter table public.ride_tracks_backup enable row level security;
revoke all on public.ride_tracks_backup from anon, authenticated;
