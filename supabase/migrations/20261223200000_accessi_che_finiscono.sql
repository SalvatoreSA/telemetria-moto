-- Dalla revisione di sicurezza: un accesso tolto deve finire davvero.

-- 1) Chi viene tolto da un gruppo conosce ancora il codice d'invito, e prima di uscire può essersi preparato un invito
--    (per sé o per un secondo account). Quando il proprietario toglie qualcuno il codice cambia, e gli inviti fatti o
--    ricevuti da quella persona spariscono. Chi esce da solo non fa cambiare niente.
create or replace function public.after_member_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and old.user_id <> auth.uid() then
    delete from public.group_invites where group_id = old.group_id and old.user_id in (invitee_id, inviter_id);
    update public.groups set invite_code = default where id = old.group_id;
  end if;
  return null;
end $$;
revoke execute on function public.after_member_removed() from public, anon, authenticated;
drop trigger if exists member_removed on public.group_members;
create trigger member_removed after delete on public.group_members
  for each row execute function public.after_member_removed();

-- 2) Quando un giro smette di essere raggiungibile da chi non è invitato (tolto «Chi ha il link», o non più pubblico)
--    il suo link cambia: rimettendo la spunta più avanti, quelli mandati prima non tornano validi.
create or replace function public.new_share_token() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.share_token := gen_random_uuid();
  return new;
end $$;
revoke execute on function public.new_share_token() from public, anon, authenticated;
drop trigger if exists ride_link_closed on public.rides;
create trigger ride_link_closed before update of link_shared, visibility on public.rides
  for each row when ((old.link_shared or old.visibility = 'public') and not (new.link_shared or new.visibility = 'public'))
  execute function public.new_share_token();

-- 3) La posizione dal vivo: i compagni la vedono solo finché l'uscita è aperta (prima bastava essere nel gruppo), e
--    nessuno la vede dopo 12 ore dall'ultimo punto (telefono spento o senza rete al momento di fermare il giro: la riga
--    resterebbe accesa). Dodici ore e non pochi minuti: l'ultimo punto di chi non risponde più serve a trovarlo.
create or replace function public.open_session_group(sid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select group_id from public.group_sessions where id = sid and ended_at is null;
$$;
revoke execute on function public.open_session_group(uuid) from public, anon;
grant execute on function public.open_session_group(uuid) to authenticated;
alter policy "posizioni visibili" on public.live_positions
  using (user_id = (select auth.uid()) or (active and updated_at > now() - interval '12 hours'
    and ((select auth.uid()) = any (notify_ids) or public.is_group_member(public.open_session_group(session_id)))));
create or replace function public.get_follow_position(token uuid)
returns table (display_name text, lat double precision, lon double precision,
               speed double precision, heading double precision, active boolean,
               updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.display_name, l.lat, l.lon, l.speed, l.heading, l.active, l.updated_at
  from public.live_positions l join public.profiles p on p.id = l.user_id
  where l.follow_token = token and l.updated_at > now() - interval '12 hours';
$$;
