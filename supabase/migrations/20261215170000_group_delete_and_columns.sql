-- Eliminare un gruppo con giri registrati nelle sue uscite falliva: le azioni delle chiavi
-- esterne azzerano group_id e session_id in due passi separati, e a metà strada il giro
-- viola il vincolo "session_id is null or group_id is not null" o il controllo di appartenenza.
-- Prima di eliminare il gruppo i suoi giri lo perdono insieme all'uscita, in un solo passo.
create function public.detach_group_rides() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.rides set group_id = null, session_id = null where group_id = old.id;
  return old;
end $$;

create trigger groups_detach_rides before delete on public.groups
  for each row execute function public.detach_group_rides();

-- Il controllo vale quando gruppo o uscita cambiano davvero, non a ogni riscrittura della riga
-- (chi ha lasciato il gruppo non deve bloccare la chiusura di un'uscita).
create or replace function public.check_ride_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.group_id is not null
     and (tg_op = 'INSERT' or new.group_id is distinct from old.group_id)
     and not exists (select 1 from public.group_members
                     where group_id = new.group_id and user_id = new.owner_id) then
    raise exception 'not_group_member';
  end if;
  if new.session_id is not null
     and (tg_op = 'INSERT' or new.session_id is distinct from old.session_id
          or new.group_id is distinct from old.group_id)
     and (select group_id from public.group_sessions where id = new.session_id) is distinct from new.group_id then
    raise exception 'session_group_mismatch';
  end if;
  return new;
end $$;

revoke execute on function public.detach_group_rides() from public, anon, authenticated;
revoke execute on function public.check_ride_group() from public, anon, authenticated;

-- Le regole di modifica dicono chi può cambiare una riga, non quali colonne: senza limiti
-- chi riceve un allarme poteva spostarne la posizione, un membro riscrivere chi ha avviato
-- un'uscita, un utente cambiare il nome utente con cui accede. Restano solo le colonne
-- che l'app modifica davvero.
revoke update on public.alerts from anon, authenticated;
grant update (status) on public.alerts to authenticated;
revoke update on public.group_sessions from anon, authenticated;
grant update (ended_at) on public.group_sessions to authenticated;
revoke update on public.profiles from anon, authenticated;
grant update (display_name) on public.profiles to authenticated;
revoke update on public.notifications from anon, authenticated;
grant update (read) on public.notifications to authenticated;

-- Reinvitare qualcuno: l'invito precedente (magari rifiutato, o mandato da un altro membro)
-- va tolto prima, altrimenti il nuovo urta contro il vincolo (group_id, invitee_id).
drop policy "chi invita annulla" on public.group_invites;
create policy "chi invita annulla" on public.group_invites for delete to authenticated
  using (inviter_id = auth.uid() or invitee_id = auth.uid() or public.is_group_member(group_id));
