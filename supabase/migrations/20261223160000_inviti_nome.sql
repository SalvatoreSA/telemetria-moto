-- Chi riceve un invito non è ancora del gruppo, quindi non ne può leggere la riga: nell'app si leggeva «ti ha
-- invitato nel gruppo .», senza il nome. Questa funzione dà i propri inviti in attesa col solo nome del gruppo e di chi
-- invita (non il codice né altro). Stessa forma di prima, così l'app cambia solo la chiamata.
create or replace function public.my_invites()
returns table (id uuid, status text, created_at timestamptz, groups jsonb, profiles jsonb)
language sql stable security definer set search_path = '' as $$
  select i.id, i.status, i.created_at, jsonb_build_object('name', g.name), jsonb_build_object('display_name', p.display_name)
  from public.group_invites i
  join public.groups g on g.id = i.group_id
  left join public.profiles p on p.id = i.inviter_id
  where i.invitee_id = (select auth.uid()) and i.status = 'pending'
  order by i.created_at desc
$$;
revoke all on function public.my_invites() from public, anon;
grant execute on function public.my_invites() to authenticated;
