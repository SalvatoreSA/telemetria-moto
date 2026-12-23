---
name: web-moderno
description: Consulta le guide ufficiali di Google Chrome sulle tecniche web di oggi (Modern Web Guidance) e le applica a Piega con giudizio. Usala prima di scrivere da zero qualcosa che il browser sa già fare - finestre e pannelli, moduli e password, trascinamenti, transizioni fra pagine, installazione dell'app, immagini e video, caricamento veloce, accessibilità, sicurezza della pagina (CSP, HTML inserito) - e quando il proprietario dice «è lento ad aprirsi», «scatta», «si può fare come le app vere?». Non serve per database, sensori e script.
---

# Tecniche web di oggi, dalle guide ufficiali

Quello che si ricorda sul web invecchia in fretta. Google pubblica guide brevi e aggiornate, con gli esempi e cosa fare sui browser che non hanno ancora una novità
([Modern Web Guidance](https://developer.chrome.com/docs/modern-web-guidance), licenza Apache 2.0). Qui si usano dal pacchetto npm, a versione fissa.

## Come si usa

```
export DISABLE_TELEMETRY=1            # sempre: altrimenti il programma manda a Google le ricerche che si fanno
G="npx -y modern-web-guidance@1.0.5"
$G search "light dismiss dialog"      # 2-5 parole in inglese, una cosa sola per volta
$G retrieve dialog                    # la guida intera (più d'una: a,b,c)
$G list -c performance                # tutte quelle di un argomento
$G legacy-scan js --json              # cerca tecniche superate in una cartella
```

Nelle ricerche solo il nome della tecnica: mai nomi di persone, del progetto o dati dell'app.
Gli argomenti più utili qui: `accessibility`, `security`, `performance`, `privacy`, `form-factor-adaptation`, `natural-interactions`, `autofill-sign-in-form`, `efficient-background-processing`.

## Prima di applicare una guida

Una guida non conosce Piega. Vale solo se passa da qui:
- **iPhone prima di tutto.** Chi guida ha spesso un iPhone di qualche anno: una tecnica recente si usa solo se, dove manca, l'app funziona lo stesso. Si controlla che la funzione ci sia, mai il modello del telefono.
- **Niente build, niente librerie nuove** se si può evitare: file serviti così come sono da GitHub Pages, che non permette intestazioni HTTP proprie (le regole di sicurezza della pagina stanno in un `<meta>` di `index.html`).
- **`#app` è l'unico elemento che scorre** e `.dash` blocca ridisegni e ricariche: le tecniche che contano sullo scorrimento della finestra non funzionano.
- L'identità non cambia per una tecnica (skill `interfaccia`).
- `legacy-scan` segnala anche pure questioni di stile (`toSorted`, `replaceChildren`): riscrivere codice che funziona per quello è rischio senza guadagno, e `toSorted` lascia fuori gli iPhone più vecchi. Si guarda solo ciò che
  cambia qualcosa per chi usa l'app.

Dopo: prova con `node test/guarda.cjs --tutto <pagina>` e, se riguarda la velocità, misura **prima e dopo** con `node test/perf.cjs`.
