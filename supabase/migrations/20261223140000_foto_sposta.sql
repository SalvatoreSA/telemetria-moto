-- Foto spostata in un altro punto del giro: un aggiornamento solo, al posto di togliere la riga e rifarla.
-- Se la rete cadeva a metà, la foto spariva dal giro e il suo file restava senza nessuno che lo indicasse.
-- Si possono cambiare soltanto l'istante e la posizione, e solo delle proprie foto.
drop policy if exists ride_photos_sposta on public.ride_photos;
create policy ride_photos_sposta on public.ride_photos for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant update (t_ms, lat, lon) on public.ride_photos to authenticated;
