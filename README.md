# Piega

Telemetria per moto dal telefono: velocità, piega, forze G, giri da soli e in gruppo.
App web installabile (PWA), pubblicata su GitHub Pages: https://salvatoresa.github.io/telemetria-moto/

## Cosa fa

- **Registrazione**: GPS, accelerometro e giroscopio fusi a 10 campioni al secondo.
  La piega si stima dall'imbardata (`atan(v·ω/g)`) unita al rollio integrato; destra/sinistra
  e accelera/frena vengono imparati da soli confrontando i sensori con il GPS.
- **Cruscotto**: velocità, piega con massimi destro/sinistro, cerchio G, distanza. Schermo sempre acceso.
- **Analisi**: mappa colorata per velocità, piega o G; grafici sincronizzati; cerchio G; confronto tra giri.
- **Gruppi**: si creano liberamente, si invita con codice, link o nome utente (notifica).
- **Uscite di gruppo**: posizione live dei compagni, giri condivisi col gruppo, replay di tutti insieme.
- **Condivisione**: giri privati, condivisi con persone o con un link, oppure pubblici e cercabili in Esplora.
- **Posizione live in solitaria**: link «seguimi» a scelta.
- **Allarme caduta**: urto o telefono ribaltato a moto ferma → 30 s per annullare → notifica push al gruppo
  o alle persone scelte, con la posizione.
- **Senza rete**: i giri restano sul telefono e si caricano appena c'è connessione.

## Struttura

- `index.html`, `css/`, `js/`: l'app (JavaScript senza build). `js/recorder.js` contiene la fusione dei sensori.
- `vendor/`: Leaflet e supabase-js.
- `sw.js`, `manifest.webmanifest`, `icons/`: installazione e notifiche push.
- `supabase/migrations/`: schema del database e regole di sicurezza (RLS).
- `supabase/functions/`: `notify` (notifiche push) e `reset-password` (il creatore di un gruppo reimposta la password di un membro).
- `scripts/sql.sh`: esegue SQL sul progetto tramite l'API di gestione di Supabase.

## Backend

Supabase (progetto `cipomofjapihjneruiqg`). URL e chiave publishable sono in `js/config.js` (pubbliche per natura).
Le chiavi VAPID private e la service role restano nei segreti di Supabase, mai nel repository.
Il login è con nome utente e password: dietro le quinte l'email è `nome@users.piega.app`, senza conferma.
