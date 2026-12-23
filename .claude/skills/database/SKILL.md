---
name: database
description: Cambia o controlla il database e le funzioni di Piega su Supabase (tabelle, colonne, regole di accesso RLS, funzioni SQL, contenitore delle foto, canali in tempo reale, funzioni edge) senza aprire buchi e senza dimenticare i passi. Usala per qualunque richiesta che abbia bisogno di salvare un dato nuovo, cambiare chi vede cosa, velocizzare una lettura, correggere un dato sbagliato, guardare i numeri del backoffice, e per ogni modifica in supabase/ o in js/api.js, anche se il proprietario non nomina il database.
---

# Database di Piega

Un solo database, quello vero: non esiste una copia di prova. L'app è pubblica e parla direttamente con lui, quindi la sicurezza sta **solo** nelle regole di accesso.
Prima di scrivere leggi `docs/DATI.md`; per come scrivere SQL veloce c'è la skill `supabase-postgres-best-practices`.

Il proprietario ha autorizzato le modifiche in anticipo, ma vuole **sempre** il riassunto. Fanno eccezione le cose che non si recuperano (cancellare dati di persone vere): si chiede prima.

## Passi per una modifica

1. **Guarda com'è adesso**, non come lo ricordi: `./scripts/sql.sh -c "select …"`, `pg_get_functiondef`, `pg_policies`.
2. **Migrazione nuova** `supabase/migrations/AAAAMMGGhhmmss_nome.sql`, più recente dell'ultima. Un commento in testa dice a cosa serve. Ripetibile (`if not exists`, `create or replace`, `drop policy if exists` prima di `create policy`).
3. **Provala senza lasciare traccia**: lo stesso file fra `begin;` e `rollback;`, con dentro qualche `select` di controllo.
4. **Applica e registra** (due passi, il secondo si dimentica):
   ```
   ./scripts/sql.sh supabase/migrations/<file>.sql
   ./scripts/sql.sh -c "insert into supabase_migrations.schema_migrations(version, name) values ('AAAAMMGGhhmmss','nome')"
   ```
   Una risposta con `"message"` è un errore anche se l'uscita del comando è 0. Funzioni o colonne nuove che l'app non vede: `notify pgrst, 'reload schema'`.
5. **App**: letture con `cached(…)`, e **ogni scrittura chiama `changed()`**, altrimenti le pagine mostrano i dati vecchi. I telefoni hanno per un po' la versione precedente dell'app: non togliere né
   rinominare ciò che usa, si aggiunge e si toglie in una pubblicazione dopo.
6. **Prove.** In `test/backend.mjs` una prova per il sì (chi deve, può) e una per il no (un altro utente, chi non ha account). Poi `NODE_USE_ENV_PROXY=1 node test/backend.mjs`.
7. **Consigli di Supabase**: `node scripts/consigli-db.mjs` mostra solo quelli nuovi. O si sistemano, o si aggiungono all'elenco dello script col perché.
8. `docs/DATI.md`, poi il **riassunto al proprietario**: cosa è cambiato, perché, chi vede cosa in più o in meno.

## Regole che qui valgono sempre

- Tabella nuova: `enable row level security` e una regola per ogni operazione permessa. Nessuna regola = nessuno entra dall'app (giusto per `admins`, `recovery_codes`, `ride_tracks_backup`).
- Nelle regole `(select auth.uid())` e non `auth.uid()`: si calcola una volta sola invece che per ogni riga.
- Regole che si guardano a vicenda (giri ↔ gruppi) girano all'infinito: si passa da una funzione `security definer` (`can_view_ride`, `is_group_member`).
- `security definer` solo se serve, con `set search_path = ''`, nomi completi (`public.rides`), `revoke execute … from public, anon` e `grant` a chi la usa. È dentro la funzione che si controlla chi chiama.
- `update` vuole `with check` oltre a `using`, o un pilota può intestare una sua riga a un altro. Le colonne che non si devono cambiare (proprietario, nome utente) si proteggono con i permessi di colonna o un trigger.
- Un indice su ogni chiave esterna: senza, cancellare un utente o un giro scorre tutta la tabella.
- Le foto non si cancellano con l'SQL (Supabase lo vieta): dall'app, o come fa `scripts/pulizia.mjs`.
- Canali in tempo reale privati: la regola è su `realtime.messages` (`can_join_voice`). Il piano gratuito ha un tetto di messaggi al mese: niente invii più fitti di uno al secondo, e solo se qualcuno ascolta.

## Segreti

La chiave per `api.supabase.com` la mette il proxy: negli script resta scritto `proxy-injected`. Service role, VAPID privata e password del database non si leggono, non si scrivono e non si chiedono in chat.
Funzioni edge: comandi in `docs/OPERAZIONI.md`; i loro segreti stanno nel pannello di Supabase.

## Correggere i dati di un giro

Prima una copia in `ride_tracks_backup` (lo fa `scripts/ricalcola.mjs --sql`), poi la modifica, poi si guarda il giro nell'app. I conti del giro (`curves`, `score`, `lean_typ`, `sketch`) si fanno sulla traccia
**come viene salvata**, altrimenti elenco e pagina dicono numeri diversi.
