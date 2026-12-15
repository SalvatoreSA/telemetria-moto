-- Controllo del nome utente durante la registrazione, prima di avere un account.
create or replace function public.username_taken(u text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where lower(username::text) = lower(trim(u)));
$$;
grant execute on function public.username_taken(text) to anon, authenticated;
