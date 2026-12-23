-- Cancellarsi da Piega: due correzioni trovate rileggendo il codice.
-- 1) Il permesso di reimpostare la password si dà a una persona, chi ha creato il gruppo. Quando il gruppo passa a un
--    altro il permesso si toglie a tutti (altrimenti il nuovo proprietario potrebbe entrare nei loro account) e chi
--    l'aveva dato riceve un avviso: da quel momento gli serve il codice di recupero.
-- 2) L'app deve togliere i file delle foto prima di chiamare la funzione. Con prova = true si sa prima se la
--    cancellazione verrebbe rifiutata, così nessuno perde le foto e resta con l'account.
drop function if exists public.delete_my_account();
create or replace function public.delete_my_account(prova boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare io uuid := auth.uid();
begin
  if io is null then raise exception 'not_authenticated'; end if;
  -- il backoffice non resta senza nessuno che ci entra
  if exists (select 1 from public.admins where user_id = io) and not exists (select 1 from public.admins where user_id <> io) then
    raise exception 'last_admin';
  end if;
  if prova then return; end if;
  -- i file delle foto non si possono togliere da qui (Storage lo vieta): li toglie prima l'app. Se ne resta uno ci si
  -- ferma, altrimenti rimarrebbe per sempre senza nessuno che lo indica
  if exists (select 1 from storage.objects where bucket_id = 'foto' and (storage.foldername(name))[1] = io::text) then
    raise exception 'photos_left';
  end if;
  with passati as (
    update public.groups g set owner_id = e.user_id
      from (select distinct on (m.group_id) m.group_id, m.user_id
            from public.group_members m join public.groups x on x.id = m.group_id and x.owner_id = io
            where m.user_id <> io order by m.group_id, m.joined_at, m.user_id) e
      where g.id = e.group_id returning g.id, g.owner_id, g.name),
  membri as (
    update public.group_members m set allow_reset = false, role = case when m.user_id = p.owner_id then 'owner' else m.role end
      from passati p where m.group_id = p.id and m.user_id <> io),
  -- (tutte le parti di questa istruzione leggono i dati di prima: qui allow_reset è ancora quello dato dal membro)
  avvisi as (
    insert into public.notifications (user_id, kind, title, body, url)
      select m.user_id, 'account', 'Se perdi la password ora ti serve il codice', 'Chi aveva creato il gruppo «' || p.name || '» ha lasciato Piega, e con lui il permesso di reimpostartela.', '#/impostazioni'
      from passati p join public.group_members m on m.group_id = p.id and m.allow_reset and m.user_id <> io)
  insert into public.notifications (user_id, kind, title, body, url)
    select p.owner_id, 'account', 'Il gruppo «' || p.name || '» adesso è tuo', 'Chi l''aveva creato ha lasciato Piega.', '#/gruppo/' || p.id from passati p;
  update public.group_sessions s set started_by = g.owner_id
    from public.groups g where g.id = s.group_id and s.started_by = io and g.owner_id <> io;
  delete from auth.users where id = io;
end $$;
revoke execute on function public.delete_my_account(boolean) from public, anon;
grant execute on function public.delete_my_account(boolean) to authenticated;
