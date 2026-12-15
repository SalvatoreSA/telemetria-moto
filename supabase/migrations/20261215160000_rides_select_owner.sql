-- Il salvataggio usa "inserisci o aggiorna": la regola di lettura deve riconoscere
-- il proprietario direttamente dalla riga, prima che il giro esista nella tabella.
drop policy "giri visibili" on public.rides;
create policy "giri visibili" on public.rides for select to authenticated
  using (owner_id = auth.uid() or visibility = 'public' or public.can_view_ride(id));
