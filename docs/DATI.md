# Dati: database, regole di accesso, funzioni

Fonte di verità: `supabase/migrations/*.sql` (in ordine di nome). Questo è il riassunto per orientarsi.

## Tabelle

| Tabella | Contenuto | Chi la vede (RLS) |
|---|---|---|
| `profiles` | `username` (citext, unico, `^[A-Za-z0-9_.-]{3,24}$`), `display_name` | tutti gli autenticati leggono; ognuno modifica il proprio |
| `groups` | nome, `owner_id`, `invite_code` | membri |
| `group_members` | `role` owner/member, `allow_reset` (il creatore può reimpostare la password) | membri dello stesso gruppo |
| `group_invites` | inviti per nome utente | invitato e chi invita |
| `group_sessions` | uscite di gruppo (`ended_at` null = in corso) | membri |
| `rides` | riepilogo del giro (distanza, massimi, bbox, `visibility` private/public, `share_token`, `link_shared`, gruppo/uscita) e, da v39, i conti per elenchi e mappe: `sketch` (traccia leggera con la piega, `js/sketch.js`), `curves`, `score` (voto medio), `lean_typ` (piega tipica), `weather` (meteo alla partenza), `roads_v` (versione del catalogo con cui si sono cercate le strade belle) | `can_view_ride`: proprietario, pubblico, gruppo, condivisi |
| `ride_tracks` | traccia codificata (`js/track.js`, formato `v:1`, differenze intere; da dic. 2026 anche `w` imbardata, `q` precisione GPS, `ng` senza GPS, da v44 `b` angolo fra la forza e il piano della moto (solo in curva: quanto si sporge il pilota) e `quality`, la qualità dei dati (con `yaw_lean`, uso della piega dalla rotazione in curva, `height`, altezza del telefono stimata, e `motion`, rifinitura di velocità e posizione a fine giro): campi in più nel JSON, nessuna migrazione) | come il giro |
| `bikes` | moto: nome, `kind` (8 tipi, `js/bikes.js`), `color`, `tyre_w` (gomma dietro, mm), contachilometri `odo_km` letto in data `odo_at` (da lì si sommano i giri) | solo il proprietario; chi vede un giro riceve solo tipo e colore (`bike_look`) |
| `bike_services` | scadenze: `every_km` e/o `every_months`, ultima volta `last_km`, `last_on` | solo il proprietario della moto |
| `ride_shares` | condivisione con persone | proprietario e destinatario |
| `ride_photos` | foto del giro (al massimo 12): percorso nel contenitore privato `foto`, punto e istante sulla traccia | chi vede il giro; le aggiunge, sposta e toglie il proprietario |
| `road_rides` | strade belle percorse da un giro: verso, curve, piega tipica e massima, voto | il proprietario e, per i giri pubblici, tutti |
| `road_reviews` | giudizio di un pilota su una strada: asfalto e traffico da 1 a 3 (con nome e posizione della strada) | solo il proprio; gli altri vedono le medie con `roads_info` |
| `live_positions` | ultima posizione (una riga per utente), `follow_token`, `notify_ids` | compagni dell'uscita / persone scelte |
| `alerts` | allarmi caduta, `notify_ids`, `status` sent/resolved | autore, destinatari, gruppo dell'uscita |
| `notifications` | notifiche in app (invite, alert, session, share) | solo il destinatario |
| `push_subscriptions` | iscrizioni web push | solo il proprio |
| `recovery_codes` | hash del codice di recupero, tentativi, blocco | nessuno (solo funzioni) |
| `diag_uploads`, `diag_parts` | diagnostica inviata (base64 di gzip a pezzi da ~1 MB), ultime 5 per persona | solo il proprio |
| `ride_tracks_backup` | copie prima di ricalcolare un giro; se il giro si cancella vanno via anche loro | nessuno (solo SQL di amministrazione) |
| `ai_analyses` | analisi AI: `kind` ride (una per giro) o history (una per persona), `status` pending/done/error, `input` inviato, `text`, `model`, `error`, `attempts` | solo il proprietario (scrive solo la funzione `coach`) |
| `admins` | chi è amministratore | nessuno (solo `is_admin()` e funzioni admin) |

Login: l'email tecnica è `<username>@users.piega.app` (senza conferma); `handle_new_user` crea il profilo
dai metadati della registrazione. Gli utenti di prova si chiamano `zz_…`.

## Funzioni SQL (RPC) principali

- Gruppi: `group_preview(code)`, `join_group(code)`, `answer_invite(invite, accept)`, `is_group_member`, `is_group_owner`, `session_group`, `open_session_group` (il gruppo di un'uscita, solo se è ancora aperta).
- Gruppi: `my_invites()` dà i propri inviti in attesa col nome del gruppo e di chi invita. Serve perché chi è invitato non è ancora
  membro e non può leggere `groups`; il codice del gruppo non esce mai da qui.
- Giri: `can_view_ride(rid)`, `get_shared_ride(token)` (con aspetto della moto e foto), `search_public_rides(...)` (Esplora: con `sketch`, curve e voto;
  **nessun ordine per velocità**), trigger `check_ride_group`, `detach_group_rides` (giri restano se il gruppo è eliminato).
  I conti del giro si fanno sulla traccia **come si salva** (`saveRide`: `decode(encode(…))`): così elenco, pagina e riepilogo dicono lo stesso numero di curve.
- Strade: `roads_info(ids)` (al massimo 100): medie dei giri pubblici, giudizi senza dire di chi, i propri giri e il proprio giudizio.
- `bike_look(rides)`: campo calcolato, tipo e colore della moto del giro. Vale il permesso di vedere quel giro.
- Garage: `my_garage()` (moto, chilometri di adesso, numeri dei giri, scadenze; con i permessi di chi chiama). `rides.bike_id` lega il giro
  alla moto; il trigger `check_ride_bike` lo azzera se la moto è di un altro; eliminata la moto, il giro resta.
- Live: `get_follow_position(token)` (link "seguimi", anche senza accesso). Il cruscotto dal vivo per chi
  segue passa da un canale Realtime broadcast `cockpit:<token>` (nessuna tabella, niente salvato; il token
  segreto del link fa da chiave, come per `get_follow_position`).
- **Voce** (`js/radio.js`, `api.voiceChannel`): nell'uscita di gruppo il canale Realtime `voce:<uscita>` è **privato**, ed entra solo chi è del gruppo
  finché l'uscita è in corso (`can_join_voice(topic)`, regole su `realtime.messages`); con chi segue il link il canale è `voce-link:<token>`, e il token
  segreto fa da chiave come per la diretta. Ci passano gli accordi per collegarsi e, se due telefoni non riescono a parlarsi direttamente, i
  pacchetti di voce compressi. Niente si salva.
- **Foto**: contenitore privato `foto` (`utente/giro/id.jpg`, solo JPEG fino a 1,5 MB). `can_view_photo(file)`: chi vede il giro vede le sue foto; con
  il solo link si apre una foto di cui si conosce il nome, ma non si può chiedere l'elenco. L'app rifà l'immagine prima di caricarla
  (`js/photos.js`): dentro non restano posizione, data né modello del telefono.
- **Accessi che finiscono davvero** (`20261223200000`): quando il proprietario toglie qualcuno da un gruppo un trigger cambia il codice d'invito e
  cancella gli inviti fatti o ricevuti da quella persona; quando un giro smette di essere raggiungibile dal link (tolta la spunta, o non più
  pubblico) il suo `share_token` cambia, quindi **l'app lo rilegge** prima di mandare il link (`api.rideLink`); i compagni leggono le posizioni solo
  finché l'uscita è aperta (`open_session_group`) e nessuno le vede dopo 12 ore dall'ultimo punto, nemmeno col link «Segui».
- **Permessi stretti** (`20261224020000`): il link di un giro cambia anche quando **si apre** (chi lo aveva letto da compagno di gruppo non lo ritrova
  valido); le analisi AI non si cancellano dall'app, perché il limite di 10 al giorno conta le righe; agli avvisi ci si iscrive solo con
  `claim_push_subscription`; chi non è entrato non ha il permesso di scrivere in nessuna tabella. Tabella nuova: niente permessi ad `anon` oltre alla lettura.
- Account: `username_taken`, `has_recovery_code`, `recovery_check`, `claim_push_subscription`.
- **Cancellarsi**: `delete_my_account(prova)` toglie l'utente e, a cascata, tutto il suo. I gruppi che ha creato passano a chi c'è da più tempo (che
  riceve un avviso), quelli dove è solo spariscono; i giri degli altri restano. Il permesso di reimpostare la password (`allow_reset`) era per chi
  aveva creato il gruppo e **non passa al nuovo proprietario**: si toglie a tutti e chi l'aveva dato riceve un avviso. Si ferma con `last_admin` se è
  l'ultimo amministratore e con `photos_left` se ci sono ancora sue foto: i file si tolgono con l'API dell'archivio, lo fa prima `api.deleteAccount`,
  che chiede la password e poi con `prova = true` si accerta che il server non rifiuterebbe (altrimenti si perderebbero le foto e non l'account).
- Diagnostica: trigger `diag_keep_last`.
- **Admin** (tutte `security definer`, controllano `is_admin()` e altrimenti errore `not_admin`):
  `is_admin()`, `admin_overview()` (conteggi, 30 giorni, spazio per tabella), `admin_users(q, lim)`,
  `admin_rides(lim)`, `admin_diag()`, `admin_diag_part(upload, part)`, `admin_alerts()`.
  Admin attuale: il profilo `Salvatore`. Aggiungerne uno: `insert into public.admins(user_id) select id from public.profiles where username = '…';` (va riassunto al proprietario).

## Funzioni edge (`supabase/functions/`, Deno)

- `notify`: crea notifiche e manda le push (invite, session, share, alert, alert_ok). Controlla che chi
  chiama sia l'autore dell'evento. Usa la service role (segreto di Supabase).
- `account-recovery`: crea/usa il codice di recupero. Pubblicata con `--no-verify-jwt` (la usa chi non è entrato). 5 errori → blocco 1 h.
- `reset-password`: il creatore di un gruppo reimposta la password di un membro che l'ha permesso (`allow_reset`), con notifica.
- `coach`: consigli di guida con l'AI tramite OpenRouter (`_shared/coach-ai.ts`: istruzioni e modelli gratuiti
  in `MODELLI`, provati in ordine se uno è al limite). Due richieste: `{tipo:'ride', ride_id, curve}` (le curve le
  calcola l'app con `rideCurveSummary` in `js/coach.js`, con le stesse funzioni del dettaglio curva; riepilogo
  del giro e media dei giri precedenti li legge la funzione). `_shared/coach-dati.ts` trasforma tutto in parole
  (chiavi già italiane, niente nomi di campi da ricopiare) e sceglie le curve da citare: le 5 più impegnate
  (più piega: è lì che si giudica la tecnica, perché su strada non tutte le curve si possono fare in modo
  sportivo), al massimo 3 per frenata e ingresso (seconda frenata da 0,35 G dopo la corda; frenata da
  0,35 G portata oltre 8° di piega, cioè trail braking: tecnica, da guardare per il rilascio) e 2 per
  l'uscita (gas riaperto 1,5-4 s dopo la corda). Dal 18/12/2026 le istruzioni sono quelle di un
  istruttore di guida sportiva (prima erano impostate sulla prudenza: niente più riferimenti alla sicurezza). Il telefono misura solo il rallentamento: sotto 0,35 G può essere solo gas chiuso (freno motore),
  quindi si dice «rallenti» e non è mai un errore.
  È strada, non pista: le curve non si ripetono, quindi i consigli sono sullo **stile** (abitudini), non
  su una curva. `stile()` descrive la curva tipica fase per fase (prima della curva: senza rallentare,
  rallentando poco o frenando deciso, con G e durata tipiche; dall'ingresso alla corda; dopo la corda;
  uscita col gas) e una frase con la «sequenza tipica»; le curve per numero restano solo come esempi da
  andare a vedere. Le verifiche proposte usano solo ciò che l'app mostra (frase del dettaglio curva,
  cerchio G, «Quanto ti sporgi»). Di quanto si sporge il pilota arriva in centimetri coi margini (`corpo_cm`; le app non ancora aggiornate mandano
  `corpo_gradi`, che si legge ancora): sotto i 4 cm una differenza non vuol dire niente, e su strada non si consiglia mai di uscire dalla sella. Sezioni: giro «In breve / Frenata e ingresso / Piega e uscita / Prossimo giro»,
  andamento «In breve / Andamento / Cosa ti limita / Da allenare». `FORMATO`
  (in `coach-ai.ts` e `js/coach.js`) è la data delle istruzioni: le analisi più vecchie si possono rifare
  (pulsante «Rifai con la nuova analisi»); va cambiata insieme alle istruzioni. e `{tipo:'history'}` (andamento degli ultimi giri, tutto calcolato nella funzione, servono 3 giri veri).
  Le prove (meno di 1 km o 2 minuti in movimento) non contano, né qui né nell'app (`realRide` in `js/coach.js`).
  Salva in `ai_analyses` e non rifà un'analisi se i dati non sono cambiati; massimo 10 nuove al giorno per persona.
  Con `stream:true` (l'app) risponde con righe JSON mentre il modello scrive: `riga` (in corso), `pezzo`,
  `dacapo` (si riparte con un altro modello), `attesa` (ogni 5 s, tiene aperta la connessione), `fine` o `errore`; il testo compare man mano. Il lavoro gira
  comunque in sottofondo (`EdgeRuntime.waitUntil`) e si salva anche se il telefono si stacca. Senza `stream`
  risponde subito (202) con la riga «in corso».
  Sette modelli gratuiti (l'ultimo è `openrouter/free`), provati due volte con 8 s di pausa;
  un modello si scarta se resta muto 50 s (quelli che ragionano scrivono anche dopo un minuto); nessun modello
  nuovo dopo 125 s. In `attempts` restano i modelli provati con esito e secondi (diagnostica). L'app rilegge la riga ogni 4 s e conta i
  secondi; se si esce e si torna l'attesa riprende. Una riga «in corso» da più di 3 minuti si può rifare.
  Mai la posizione, solo numeri. Segreto `OPENROUTER_API_KEY`.
- `_shared/push.ts`: invio web push (chiavi VAPID nei segreti di Supabase; la pubblica è in `js/config.js`).

## Regole per modificarlo

1. Nuovo file `supabase/migrations/AAAAMMGGhhmmss_nome.sql`, idempotente quando possibile
   (`create or replace`, `if not exists`).
2. Funzioni `security definer` sempre con `set search_path = ''` e nomi qualificati (`public.x`);
   `revoke execute ... from public, anon` e `grant` solo a chi serve.
3. Ogni tabella nuova: `enable row level security` e policy esplicite (o nessuna, se solo funzioni).
4. Applica e registra (vedi `docs/OPERAZIONI.md`), poi `node test/backend.mjs`.
5. **Riassumi la modifica al proprietario** (regola fissa).
