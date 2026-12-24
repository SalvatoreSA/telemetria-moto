---
name: interfaccia
description: Disegna, cambia o rivede le pagine di Piega (css/app.css, js/views/, cruscotto, grafici, testi) restando nella sua identità, su telefono dritto, girato, stretto e computer. Usala per qualunque richiesta sull'aspetto o sull'uso: «è brutto», «non si legge», «sembra scattoso», «la barra in basso», «in orizzontale», «a schermo intero», «dal PC», «dove trovo…», «sistema la grafica», e ogni volta che si aggiunge una funzione che ha una parte visibile, anche piccola.
---

# Interfaccia di Piega

Piega è uno **strumento di misura** per chi vuole guidare meglio. Al box un foglio di misura chiaro, in sella uno strumento nero. Se una pagina potrebbe stare in un'app qualunque, non è ancora Piega.
Il perché di ogni scelta è in `docs/DECISIONI.md` (non si rimette in discussione senza il proprietario); struttura e trappole in `docs/ARCHITETTURA.md`.

## Prima di disegnare

Tre domande, scritte in una riga ciascuna:
1. **A quale domanda risponde questa pagina?** Una sola. Se sono due, sono due schede o due pagine.
2. **Qual è la cosa da fare adesso?** Quella è il pulsante nero pieno, uno per pagina. Il resto è testo o contorno.
3. **Dove sta già qualcosa di simile?** L'app è cresciuta molto: si allunga ciò che c'è prima di aggiungere un'altra voce.

## Le regole che si sbagliano più spesso

- **Colori solo dalle variabili** in cima a `css/app.css`: ognuna ha il valore del foglio chiaro e quello del tema scuro (`:root[data-theme=dark]`), e il blocco `.dash, .alarm` le ridefinisce per lo strumento. Un componente che usa solo variabili va bene dappertutto. Ciò che si disegna dal codice li prende da `js/theme.js`: `ink('nome')` per tele e grafici, `mapInk()` per le mappe, `INK` per il 3D.
- **Ogni testo dentro `$t`**, la frase intera, e poi nei quattro dizionari (`docs/ARCHITETTURA.md`, «Lingue»). In tedesco le parole sono più lunghe di un terzo: se una riga sta giusta in italiano, lì va a capo.
- **Rosso `--max` solo per il massimo raggiunto.** Errori: `--bad`. Sinistra `--left` e destra `--right` solo per i dati, mai per decorare; fantasma e giro di confronto `--ghost`.
- Niente riquadri, ombre, angoli tondi, sfumature, emoji. Le sezioni si dividono con una riga (`h3`), gli elenchi sono righe (`.list`, `.item`), la carta millimetrata (`.paper`) solo dove si misura.
- Numeri con `--display` stretto e i formattatori di `js/ui.js` (virgola o punto secondo la lingua, unità sempre presente, cifre larghe uguali). Nelle scorciatoie `font:` serve la parola `extra-condensed`.
- `esc()` su ogni valore che finisce nell'HTML, anche i nomi scelti dai piloti: è la difesa contro chi scrive codice nel proprio nome.
- `#app` è l'unico elemento che scorre. Margini sicuri solo con `env()` e le variabili `--safe-*`: niente misure del telefono, niente nomi di modelli.
- Animazioni brevi, senza rimbalzi, solo dentro `prefers-reduced-motion: no-preference`; in sella ogni animazione costa batteria e attenzione.
- Comandi da toccare almeno 44 px (area, non disegno). In sella con i guanti molto di più: lì i comandi sono pochi e grandi.

## Tutti gli stati, non solo quello bello

Ogni pagina ha: attesa (tacche che si riempiono, mai una pagina bianca), vuoto (cosa fare per riempirla), errore (cosa è successo e cosa fare), **senza rete**, ospite senza account, computer (non si registra), nomi lunghissimi,
un giro senza curve, un giro senza sensori, numeri a tre cifre. Il vuoto è la prima cosa che vede chi si iscrive.

## Le parole

Parla un telemetrista: prima il numero, poi cosa vuol dire. Frasi corte, niente punti esclamativi, niente complimenti, niente parole da sviluppatore. Si dà del tu. Il margine d'errore si dichiara e si distingue misurato da calcolato.

| No | Sì |
|---|---|
| Errore durante il caricamento dei dati | Senza rete: ecco gli ultimi giri aperti |
| Ottimo lavoro! Hai fatto un giro fantastico! | 34° a destra, 2 più del solito |
| Operazione completata con successo | Giro salvato |
| Sincronizza / Submit / Conferma | Manda al gruppo / Salva / Togli |

Un pulsante dice cosa succede quando lo si tocca, con lo stesso nome dappertutto.

## Controllo prima di dire «fatto»

1. `node test/guarda.cjs --tutto <pagina>` (skill `prova-app`): zero difetti misurati, o un motivo per ognuno.
   Se hai toccato il cruscotto anche `node test/cruscotto.cjs`: su uno schermo basso il pulsante per fermare era finito fuori e nessuno se n'era accorto.
2. **Guarda le quattro immagini** e chiediti: in due secondi si capisce la cosa più importante? C'è qualcosa che si può togliere? Il pollice arriva al comando principale? In orizzontale resta spazio per il contenuto?
3. Prova con un nome di 30 lettere e con l'elenco vuoto.
4. Se hai toccato grafici o colori: skill `dataviz`, e il verso non si affida mai solo al colore (anche posizione, segno o parola).
5. Lavori grandi: `design:design-critique` e `design:accessibility-review` sulle schermate; per tecniche nuove del browser la skill `web-moderno`.
6. Parti e2e toccate, poi skill `pubblica`.

Se il proprietario manda una schermata, il difetto da correggere è quello che vede lui sul suo telefono: riproducilo prima di spiegarglielo.
