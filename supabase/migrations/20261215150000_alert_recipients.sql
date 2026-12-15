-- Allarme in solitaria: avvisa gli amici scelti quando si condivide la posizione.
alter table public.alerts add column notify_ids uuid[] not null default '{}';
alter table public.alerts add column follow_token uuid;
alter table public.live_positions add column notify_ids uuid[] not null default '{}';

drop policy "allarmi visibili" on public.alerts;
create policy "allarmi visibili" on public.alerts for select to authenticated
  using (user_id = auth.uid() or auth.uid() = any (notify_ids) or (session_id is not null
         and public.is_group_member(public.session_group(session_id))));
drop policy "chiude allarme" on public.alerts;
create policy "chiude allarme" on public.alerts for update to authenticated
  using (user_id = auth.uid() or auth.uid() = any (notify_ids) or (session_id is not null
         and public.is_group_member(public.session_group(session_id))));

-- Chi è stato scelto per gli avvisi vede anche la posizione live.
drop policy "posizioni visibili" on public.live_positions;
create policy "posizioni visibili" on public.live_positions for select to authenticated
  using (user_id = auth.uid() or (active and auth.uid() = any (notify_ids)) or (session_id is not null and active
         and public.is_group_member(public.session_group(session_id))));
