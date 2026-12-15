-- Recupero della password senza email.
--
-- 1) Codice di recupero personale. Lo genera il server (funzione account-recovery) e lo mostra
--    una volta sola; qui resta solo la sua impronta. L'app non legge né scrive questa tabella:
--    nessuna regola di accesso, e nessun permesso ai ruoli dell'app.
create table public.recovery_codes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code_hash text not null,
  created_at timestamptz not null default now(),
  failed_attempts integer not null default 0,
  locked_until timestamptz
);
alter table public.recovery_codes enable row level security;
revoke all on public.recovery_codes from anon, authenticated;

-- Verifica di un codice, in un colpo solo: la riga resta bloccata finché il controllo non è finito,
-- quindi tanti tentativi in parallelo non possono aggirare il limite di 5 errori (poi un'ora di blocco).
-- Il codice giusto non viene cancellato qui: lo fa la funzione dopo aver cambiato la password.
create function public.recovery_check(uid uuid, candidate text) returns text
language plpgsql security definer set search_path = '' as $$
declare rc public.recovery_codes;
begin
  select * into rc from public.recovery_codes where user_id = uid for update;
  if not found then return 'invalid'; end if;
  if rc.locked_until is not null and rc.locked_until > now() then return 'locked'; end if;
  if rc.code_hash = candidate then
    update public.recovery_codes set failed_attempts = 0, locked_until = null where user_id = uid;
    return 'ok';
  end if;
  if rc.failed_attempts + 1 >= 5 then
    update public.recovery_codes set failed_attempts = 0, locked_until = now() + interval '1 hour' where user_id = uid;
    return 'locked';
  end if;
  update public.recovery_codes set failed_attempts = failed_attempts + 1 where user_id = uid;
  return 'invalid';
end $$;
revoke execute on function public.recovery_check(uuid, text) from public, anon, authenticated;
grant execute on function public.recovery_check(uuid, text) to service_role;

-- L'app può sapere soltanto se il proprio codice esiste.
create function public.has_recovery_code() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.recovery_codes where user_id = auth.uid());
$$;
revoke execute on function public.has_recovery_code() from public, anon;
grant execute on function public.has_recovery_code() to authenticated;

-- 2) Il creatore di un gruppo può impostare una nuova password a un membro solo se il membro
--    gliel'ha permesso (di base no). Ogni membro cambia solo questa scelta, e solo sulla propria riga.
alter table public.group_members add column allow_reset boolean not null default false;
create policy "membro cambia le proprie scelte" on public.group_members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.group_members from anon, authenticated;
grant update (allow_reset) on public.group_members to authenticated;

-- 3) Del gruppo il creatore cambia solo nome e codice d'invito.
revoke update on public.groups from anon, authenticated;
grant update (name, invite_code) on public.groups to authenticated;

-- 4) Notifiche sull'account (password cambiata da altri o col codice).
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('invite', 'alert', 'session', 'share', 'account'));
