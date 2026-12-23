-- Cancellarsi da Piega, da soli, dalle Impostazioni.
-- Con l'utente se ne vanno a cascata giri, tracce, foto (le righe), moto, giudizi sulle strade, posizione, allarmi,
-- avvisi, diagnostiche, analisi e codice di recupero. Le cose in comune restano agli altri: un gruppo passa a chi
-- ci è entrato per primo, con le sue uscite; si cancella solo se non c'è più nessuno.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare io uuid := auth.uid();
begin
  if io is null then raise exception 'not_authenticated'; end if;
  -- i file delle foto non si possono togliere da qui (Storage lo vieta): li toglie prima l'app. Se ne resta uno ci si
  -- ferma, altrimenti rimarrebbe per sempre senza nessuno che lo indica
  if exists (select 1 from storage.objects where bucket_id = 'foto' and (storage.foldername(name))[1] = io::text) then
    raise exception 'photos_left';
  end if;
  -- il backoffice non resta senza nessuno che ci entra
  if exists (select 1 from public.admins where user_id = io) and not exists (select 1 from public.admins where user_id <> io) then
    raise exception 'last_admin';
  end if;
  with passati as (
    update public.groups g set owner_id = e.user_id
      from (select distinct on (m.group_id) m.group_id, m.user_id
            from public.group_members m join public.groups x on x.id = m.group_id and x.owner_id = io
            where m.user_id <> io order by m.group_id, m.joined_at, m.user_id) e
      where g.id = e.group_id returning g.id, g.owner_id, g.name),
  ruoli as (
    update public.group_members m set role = 'owner' from passati p where m.group_id = p.id and m.user_id = p.owner_id)
  insert into public.notifications (user_id, kind, title, body, url)
    select p.owner_id, 'account', 'Il gruppo «' || p.name || '» adesso è tuo', 'Chi l''aveva creato ha lasciato Piega.', '#/gruppo/' || p.id from passati p;
  update public.group_sessions s set started_by = g.owner_id
    from public.groups g where g.id = s.group_id and s.started_by = io and g.owner_id <> io;
  delete from auth.users where id = io;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Le copie di sicurezza dei giri ricalcolati seguono il giro: cancellato quello, va via anche la copia (prima restava).
delete from public.ride_tracks_backup b where not exists (select 1 from public.rides r where r.id = b.ride_id);
alter table public.ride_tracks_backup drop constraint if exists ride_tracks_backup_pkey;
alter table public.ride_tracks_backup add primary key (ride_id, saved_at);
alter table public.ride_tracks_backup drop constraint if exists ride_tracks_backup_ride_id_fkey;
alter table public.ride_tracks_backup add foreign key (ride_id) references public.rides (id) on delete cascade;

-- Chiavi esterne senza indice (consigli di Supabase): senza, cancellare un utente rilegge tutta la tabella.
create index if not exists ride_photos_owner on public.ride_photos (owner_id);
create index if not exists road_reviews_user on public.road_reviews (user_id);
