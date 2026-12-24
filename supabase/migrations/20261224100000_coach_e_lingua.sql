-- Il coach fatto di calcoli (js/coach.js) e le lingue. Tutto si aggiunge: va bene anche con la versione dell'app di prima.

-- 1) Gli appunti del coach, un giro per riga: medie per abilità, a sinistra e a destra (meno di 1 kB). Servono a confrontare i giri senza
--    rileggere le tracce. Tabella a parte e non una colonna di rides: un giro pubblico lo vede chiunque, che cosa limita chi lo guida no.
create table if not exists public.ride_coach (
  ride_id uuid primary key references public.rides (id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 4000),
  updated_at timestamptz not null default now()
);
create index if not exists ride_coach_owner_idx on public.ride_coach (owner_id);
alter table public.ride_coach enable row level security;
revoke all on public.ride_coach from anon, authenticated;
grant select, insert, update, delete on public.ride_coach to authenticated;
drop policy if exists "appunti: li legge il proprietario" on public.ride_coach;
create policy "appunti: li legge il proprietario" on public.ride_coach for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "appunti: li scrive il proprietario del giro" on public.ride_coach;
create policy "appunti: li scrive il proprietario del giro" on public.ride_coach for insert to authenticated
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = (select auth.uid())));
drop policy if exists "appunti: li rifà il proprietario del giro" on public.ride_coach;
create policy "appunti: li rifà il proprietario del giro" on public.ride_coach for update to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.rides r where r.id = ride_id and r.owner_id = (select auth.uid())));
drop policy if exists "appunti: li toglie il proprietario" on public.ride_coach;
create policy "appunti: li toglie il proprietario" on public.ride_coach for delete to authenticated using (owner_id = (select auth.uid()));

-- 2) La lingua di ognuno: gli avvisi li scrive il server, e vanno scritti nella lingua di chi li riceve. La imposta l'app da sé.
alter table public.profiles add column if not exists lang text not null default 'it';
alter table public.profiles drop constraint if exists profiles_lang_check;
alter table public.profiles add constraint profiles_lang_check check (lang in ('it', 'en', 'de', 'fr', 'es'));
grant update (lang) on public.profiles to authenticated;

-- 3) Anche i due avvisi che scrive il database quando qualcuno si cancella. Il testo italiano vale per chi non ha altro.
create or replace function public.in_lingua(l text, it text, en text, de text, fr text, es text) returns text
  language sql immutable set search_path = '' as $$ select coalesce(case l when 'en' then en when 'de' then de when 'fr' then fr when 'es' then es end, it) $$;
revoke execute on function public.in_lingua(text, text, text, text, text, text) from public, anon, authenticated;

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
      select m.user_id, 'account',
        public.in_lingua(u.lang, 'Se perdi la password ora ti serve il codice', 'If you lose your password you now need the code', 'Ohne Passwort hilft jetzt nur noch der Code', 'Sans mot de passe, il te faut maintenant le code', 'Si pierdes la contraseña ahora necesitas el código'),
        public.in_lingua(u.lang, 'Chi aveva creato il gruppo «' || p.name || '» ha lasciato Piega, e con lui il permesso di reimpostartela.',
          'Whoever created the group “' || p.name || '” has left Piega, and with them the permission to reset it for you.',
          'Wer die Gruppe „' || p.name || '“ erstellt hat, hat Piega verlassen, und damit ist auch die Erlaubnis weg, es für dich zurückzusetzen.',
          'La personne qui avait créé le groupe « ' || p.name || ' » a quitté Piega, et avec elle l''autorisation de le réinitialiser pour toi.',
          'Quien creó el grupo «' || p.name || '» ha dejado Piega, y con ello el permiso para restablecértela.'), '#/impostazioni'
      from passati p join public.group_members m on m.group_id = p.id and m.allow_reset and m.user_id <> io join public.profiles u on u.id = m.user_id)
  insert into public.notifications (user_id, kind, title, body, url)
    select p.owner_id, 'account',
      public.in_lingua(u.lang, 'Il gruppo «' || p.name || '» adesso è tuo', 'The group “' || p.name || '” is now yours', 'Die Gruppe „' || p.name || '“ gehört jetzt dir', 'Le groupe « ' || p.name || ' » est maintenant à toi', 'El grupo «' || p.name || '» ahora es tuyo'),
      public.in_lingua(u.lang, 'Chi l''aveva creato ha lasciato Piega.', 'The person who created it has left Piega.', 'Wer sie erstellt hat, hat Piega verlassen.', 'La personne qui l''avait créé a quitté Piega.', 'Quien lo creó ha dejado Piega.'), '#/gruppo/' || p.id
    from passati p join public.profiles u on u.id = p.owner_id;
  update public.group_sessions s set started_by = g.owner_id
    from public.groups g where g.id = s.group_id and s.started_by = io and g.owner_id <> io;
  delete from auth.users where id = io;
end $$;
revoke execute on function public.delete_my_account(boolean) from public, anon;
grant execute on function public.delete_my_account(boolean) to authenticated;
