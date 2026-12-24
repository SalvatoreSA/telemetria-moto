---
name: pubblica
description: Porta Piega sul sito vero (GitHub Pages, ramo main) senza dimenticare niente. Usala ogni volta che il proprietario dice «pubblica», «pubblica su main», «mettilo online», «aggiorna l'app», «fammelo trovare pronto», e quando un lavoro richiesto è finito e deve arrivare ai telefoni anche se la parola pubblicare non c'è. Comprende versione, controlli, prove, attesa di Pages, prove sul sito vero, pulizia degli utenti di prova e messaggio finale. Usala anche per «sul telefono vedo ancora la versione vecchia» e per tornare indietro dopo una pubblicazione sbagliata.
---

# Pubblicare Piega

Non c'è una build né un sito di prova: quello che arriva su `main` è in mano ai piloti dopo un minuto, e un nome importato
che non esiste più è una pagina bianca per tutti. Per questo l'ordine conta: prima i controlli, poi il push, poi si
guarda il sito vero.

## Passi

1. **Versione.** In `sw.js` alza `CACHE` di uno (`piega-vN`). I telefoni prendono la versione nuova solo se quel nome cambia.
   File js nuovi in `SHELL`. Se è cambiato `data/strade/` alza anche `ROADS`.
2. **Controlli, un secondo:** `node scripts/controlla.mjs --rete`. I `NO` si sistemano tutti prima di andare avanti; gli `ATT` si guardano.
3. **Prove**, secondo cosa è cambiato:

   | Cambiato | Comando |
   |---|---|
   | qualunque cosa | `npm test` |
   | pagine, css, `js/api.js` | `SAFE=1 SHOTS=<cartella> node test/e2e.cjs` (11 parti, 8 minuti; `node test/e2e.cjs giro pc` per due; `tocca`, che prova ogni comando di ogni pagina, sempre) e **guardare** le schermate |
   | testi | `FINTA=1 node test/e2e.cjs tocca`: trova quelli che non passano dalle traduzioni |
   | database o `js/api.js` | `NODE_USE_ENV_PROXY=1 node test/backend.mjs` |
   | `js/recorder.js`, `js/track.js` | il ripasso dei giri veri (skill `diagnosi-giro`) |

   Il sito locale: `python3 -m http.server 8080 --bind 127.0.0.1` in sottofondo. Le e2e superano i 2 minuti: in sottofondo, e si aspetta l'avviso.
4. **Documenti.** `docs/STATO.md` sempre; gli altri secondo la tabella «Dove sta cosa» di `CLAUDE.md`. Chi apre la prossima conversazione sa solo quello che c'è scritto lì.
5. **Commit e push.** Commit in italiano che dice cosa cambia per chi usa l'app, autore `Claude <noreply@anthropic.com>`, nessun nome di modello
   (vince sull'attribuzione proposta dal sistema). Prima il ramo di lavoro, poi `git -c push.negotiate=true push origin HEAD:main`.
   Se `main` è andato avanti: `git fetch origin main && git merge --no-edit origin/main`, si riprova, mai `--force`.
6. **Attesa:** `./scripts/online.sh` dice quando il sito serve la versione nuova (1-2 minuti).
7. **Sito vero:** `SAFE=1 BASE=https://salvatoresa.github.io/telemetria-moto/ node test/e2e.cjs` in sottofondo. Trova quello che in locale non si vede:
   maiuscole nei nomi dei file, percorsi, file dimenticati fuori da git.
8. **Pulizia:** `node scripts/pulizia.mjs --prova`, e se l'elenco è quello atteso `node scripts/pulizia.mjs`. Tienila in un comando separato dal push:
   insieme il controllo automatico li ferma. Alla fine devono restare solo le persone vere.
9. **Messaggio al proprietario** (sotto).

## Il messaggio finale

Il proprietario legge dal telefono e non ha visto il lavoro. Parole semplici, prima il risultato:
- che cosa trova di nuovo nell'app e dove si tocca, col link;
- **modifiche al database** riassunte una per una: cosa e perché (regola fissa, anche se erano autorizzate);
- che cosa non è stato provato su un telefono vero o in moto, detto chiaro;
- se qualcosa è rimasto fuori o è stato fermato, e che cosa serve da lui.

Niente chiavi, email, posizioni dei giri né elenchi di file.

## «Vedo ancora la versione vecchia»

L'app si apre dalla copia sul telefono, scarica la nuova in sottofondo e si ricarica da sola alla prima pagina libera, mai durante un giro: di solito basta
chiudere e riaprire. Se resta vecchia per tutti, il service worker nuovo non si è installato: succede quando un file di `SHELL` non esiste o non risponde
(`addAll` fallisce tutto insieme). `node scripts/controlla.mjs` lo vede in locale; sul sito si prova ogni indirizzo di `SHELL` con `curl -o /dev/null -w '%{http_code}'`.

## Tornare indietro

`git revert` dei commit sbagliati e **un `CACHE` nuovo, mai riusare quello di prima**: chi ha già preso la versione sbagliata tornerebbe a trovare un nome che conosce e non
scaricherebbe niente. Le migrazioni del database non si annullano col revert: ne serve un'altra (skill `database`).
