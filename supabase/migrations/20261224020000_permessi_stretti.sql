-- Dalla passata delle skill su Supabase e sicurezza: togliere permessi che l'app non usa.

-- 1) Il limite di 10 analisi AI al giorno conta le righe di ai_analyses: chi le cancellava ripartiva da zero e poteva
--    consumare la quota gratuita di tutti. L'app non le cancella mai (se ne vanno col giro o con l'account).
drop policy if exists "cancella analisi" on public.ai_analyses;
revoke insert, update, delete on public.ai_analyses from authenticated;

-- 2) Un telefono si iscrive agli avvisi solo con claim_push_subscription, che controlla l'indirizzo. Scrivendo nella
--    tabella si saltava il controllo, e il server avrebbe mandato richieste a un indirizzo qualunque.
revoke insert, update on public.push_subscriptions from authenticated;

-- 3) Chi non è entrato non scrive da nessuna parte: lo vietavano già le regole, ora anche i permessi (se un domani una
--    regola fosse sbagliata non basterebbe). Truncate, trigger e references non servono a nessuno dei due.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- 4) Il link di un giro cambia anche quando si apre, non solo quando si chiude: chi vedeva il giro da compagno di gruppo
--    poteva leggerne il link prima, uscire, e trovarlo valido il giorno in cui il proprietario lo accendeva.
drop trigger if exists ride_link_closed on public.rides;
drop trigger if exists ride_link_changed on public.rides;
create trigger ride_link_changed before update of link_shared, visibility on public.rides
  for each row when ((old.link_shared or old.visibility = 'public') is distinct from (new.link_shared or new.visibility = 'public'))
  execute function public.new_share_token();
