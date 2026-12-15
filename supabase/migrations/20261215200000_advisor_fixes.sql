-- Correzioni suggerite dagli avvisi di Supabase (Security e Performance Advisor).

-- 1. Le funzioni di appoggio delle regole di accesso servono solo agli utenti con un account:
--    chi non ha fatto l'accesso non deve poterle chiamare (le funzioni pubbliche come
--    get_shared_ride, get_follow_position e username_taken restano aperte a tutti).
revoke execute on function public.is_group_member(uuid), public.is_group_owner(uuid),
  public.session_group(uuid), public.can_view_ride(uuid) from public, anon;
grant execute on function public.is_group_member(uuid), public.is_group_owner(uuid),
  public.session_group(uuid), public.can_view_ride(uuid) to authenticated, service_role;

-- La funzione che attiva da sola la sicurezza sulle nuove tabelle parte solo come evento del
-- database: nessuno deve poterla chiamare direttamente.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

comment on table public.recovery_codes is
  'Codici di recupero (solo impronte). Nessuna regola di accesso apposta: la legge e scrive solo la funzione account-recovery con il ruolo di servizio.';

-- 2. Regole di accesso: auth.uid() calcolato una volta per richiesta invece che riga per riga.
alter policy "allarmi visibili" on public.alerts
  using (((user_id = (select auth.uid())) OR ((select auth.uid()) = ANY (notify_ids)) OR ((session_id IS NOT NULL) AND public.is_group_member(public.session_group(session_id)))));
alter policy "chiude allarme" on public.alerts
  using (((user_id = (select auth.uid())) OR ((select auth.uid()) = ANY (notify_ids)) OR ((session_id IS NOT NULL) AND public.is_group_member(public.session_group(session_id)))));
alter policy "lancia allarme" on public.alerts
  with check (((user_id = (select auth.uid())) AND ((session_id IS NULL) OR public.is_group_member(public.session_group(session_id)))));
alter policy "chi invita annulla" on public.group_invites
  using (((inviter_id = (select auth.uid())) OR (invitee_id = (select auth.uid())) OR public.is_group_member(group_id)));
alter policy "inviti visibili" on public.group_invites
  using (((invitee_id = (select auth.uid())) OR public.is_group_member(group_id)));
alter policy "membri invitano" on public.group_invites
  with check (((inviter_id = (select auth.uid())) AND public.is_group_member(group_id)));
alter policy "esci o rimuovi" on public.group_members
  using ((((user_id = (select auth.uid())) AND (role <> 'owner'::text)) OR (public.is_group_owner(group_id) AND (role <> 'owner'::text))));
alter policy "membro cambia le proprie scelte" on public.group_members
  using ((user_id = (select auth.uid())))
  with check ((user_id = (select auth.uid())));
alter policy "chi l'ha avviata elimina" on public.group_sessions
  using (((started_by = (select auth.uid())) OR public.is_group_owner(group_id)));
alter policy "membri avviano uscite" on public.group_sessions
  with check (((started_by = (select auth.uid())) AND public.is_group_member(group_id)));
alter policy "crea gruppo" on public.groups
  with check ((owner_id = (select auth.uid())));
alter policy "proprietario elimina" on public.groups
  using ((owner_id = (select auth.uid())));
alter policy "proprietario modifica" on public.groups
  using ((owner_id = (select auth.uid())))
  with check ((owner_id = (select auth.uid())));
alter policy "aggiorna posizione" on public.live_positions
  using ((user_id = (select auth.uid())))
  with check (((user_id = (select auth.uid())) AND ((session_id IS NULL) OR public.is_group_member(public.session_group(session_id)))));
alter policy "cancella posizione" on public.live_positions
  using ((user_id = (select auth.uid())));
alter policy "posizioni visibili" on public.live_positions
  using (((user_id = (select auth.uid())) OR (active AND ((select auth.uid()) = ANY (notify_ids))) OR ((session_id IS NOT NULL) AND active AND public.is_group_member(public.session_group(session_id)))));
alter policy "scrive posizione" on public.live_positions
  with check (((user_id = (select auth.uid())) AND ((session_id IS NULL) OR public.is_group_member(public.session_group(session_id)))));
alter policy "cancella notifiche" on public.notifications
  using ((user_id = (select auth.uid())));
alter policy "notifiche proprie" on public.notifications
  using ((user_id = (select auth.uid())));
alter policy "segna lette" on public.notifications
  using ((user_id = (select auth.uid())))
  with check ((user_id = (select auth.uid())));
alter policy "profilo proprio" on public.profiles
  using ((id = (select auth.uid())))
  with check ((id = (select auth.uid())));
alter policy "iscrizioni push proprie" on public.push_subscriptions
  using ((user_id = (select auth.uid())))
  with check ((user_id = (select auth.uid())));
alter policy "condivide il proprietario" on public.ride_shares
  with check ((EXISTS ( SELECT 1
   FROM public.rides r
  WHERE ((r.id = ride_shares.ride_id) AND (r.owner_id = (select auth.uid()))))));
alter policy "condivisioni visibili" on public.ride_shares
  using (((user_id = (select auth.uid())) OR (EXISTS ( SELECT 1
   FROM public.rides r
  WHERE ((r.id = ride_shares.ride_id) AND (r.owner_id = (select auth.uid())))))));
alter policy "toglie condivisione" on public.ride_shares
  using (((user_id = (select auth.uid())) OR (EXISTS ( SELECT 1
   FROM public.rides r
  WHERE ((r.id = ride_shares.ride_id) AND (r.owner_id = (select auth.uid())))))));
alter policy "aggiorna traccia" on public.ride_tracks
  using ((EXISTS ( SELECT 1
   FROM public.rides r
  WHERE ((r.id = ride_tracks.ride_id) AND (r.owner_id = (select auth.uid()))))));
alter policy "scrive traccia" on public.ride_tracks
  with check ((EXISTS ( SELECT 1
   FROM public.rides r
  WHERE ((r.id = ride_tracks.ride_id) AND (r.owner_id = (select auth.uid()))))));
alter policy "crea giro" on public.rides
  with check ((owner_id = (select auth.uid())));
alter policy "elimina giro" on public.rides
  using ((owner_id = (select auth.uid())));
alter policy "giri visibili" on public.rides
  using (((owner_id = (select auth.uid())) OR (visibility = 'public'::text) OR public.can_view_ride(id)));
alter policy "modifica giro" on public.rides
  using ((owner_id = (select auth.uid())))
  with check ((owner_id = (select auth.uid())));

-- 3. Indici sulle chiavi esterne che non ne avevano (eliminazione account e ricerche più veloci).
create index if not exists alerts_user_id_idx on public.alerts (user_id);
create index if not exists group_invites_inviter_id_idx on public.group_invites (inviter_id);
create index if not exists group_sessions_started_by_idx on public.group_sessions (started_by);
create index if not exists groups_owner_id_idx on public.groups (owner_id);
