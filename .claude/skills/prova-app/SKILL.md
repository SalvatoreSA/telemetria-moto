---
name: prova-app
description: Avvia Piega in locale, la guarda e la usa come farebbe un pilota, con un utente di prova e i sensori finti (GPS, giroscopio, accelerometro). Usala per «avvia l'app», «fammi vedere come viene», «fai uno screenshot», per riprodurre un difetto segnalato dal proprietario, per controllare che una modifica funzioni davvero e non solo nei test, e per provare cruscotto, gruppi, replay 3D, voce o senza rete, su telefono, telefono girato e computer.
---

# Provare Piega dal vivo

Una modifica all'interfaccia non è finita finché non si è vista. Qui c'è il modo più corto per vederla.

## Avvio

```
(setsid nohup python3 -m http.server 8080 --bind 127.0.0.1 > /dev/null 2>&1 &)   # dalla cartella del progetto
node test/guarda.cjs home giri giro
```

`test/guarda.cjs` crea (e ricorda) un utente `zz_…` con una moto e tre giri, uno su una strada vera del Mugello, fotografa le pagine chieste e scrive i difetti che
si possono misurare: errori della pagina, cose che escono di lato, testi tagliati, poco contrasto, comandi piccoli per un dito o senza nome.

| Vuoi vedere | Comando |
|---|---|
| telefono, girato, stretto (320) e computer | `node test/guarda.cjs --tutto giro` |
| una scheda o un pannello | `node test/guarda.cjs 'giro@[data-tab=strada]'` (tocca in ordine: `pagina@selettore@selettore`) |
| la pagina intera | `--intera` |
| il cruscotto in marcia | `node test/guarda.cjs --tel --land cruscotto` |
| col tema scuro, in un'altra lingua | `node test/guarda.cjs --scuro giro`, `node test/guarda.cjs --lingua de giro` (en, de, fr, es) |
| le parole che non passano dalle traduzioni | `node test/guarda.cjs --finta giro` |
| un indirizzo qualunque | `node test/guarda.cjs '#/gruppo/<id>'` |

Poi **apri le immagini**: i difetti misurati dicono dove guardare, non se è bello o se si capisce.

## Provare un percorso intero

Per riprodurre un difetto o seguire un'azione dall'inizio alla fine scrivi uno script nella cartella temporanea coi mattoni di `test/e2e/lib.cjs`:

```js
const { part, ok, open, signup, sensors, circle, hold, saveRide, sleep } = require('/home/user/telemetria-moto/test/e2e/lib.cjs');
part(async browser => {
  const t = await open(browser), { page, ctx } = t; await signup(t, 'Pilota Prova');
  await saveRide(page, { road: { lat: 43.9, lon: 11.6 }, title: 'Prova', visibility: 'private' });   // un giro già fatto
  await t.go('#/registra', '#rows'); await sensors(page); await page.click('#startBtn');              // parte coi sensori finti
  await page.evaluate(() => { window.__sim.yaw = -11.5; });                                            // imbardata, °/s (− = destra)
  const at = circle(100, 20); for (let s = 0; s < 20; s++) { await ctx.setGeolocation(at(s)); await sleep(1000); }
  await t.shot('cruscotto'); await hold(page, '#stop');                                                // «Stop» si tiene premuto
});
```

Esempi già fatti, da copiare: due telefoni insieme, voce e allarme in `test/e2e/gruppo.cjs`; percorso sul cruscotto in `test/e2e/strade.cjs`; fantasma, replay 3D e
video in `test/e2e/replay.cjs`; rete che manca e lenta in `test/e2e/senzarete.cjs`; interruzione e schermo girato in `test/e2e/giro.cjs`.

## Cose che ingannano

- `page.goto` sullo stesso indirizzo non ricarica (cambia solo `#`): si usa `t.go`, che aspetta la pagina **nuova**, non i resti della vecchia.
- Il service worker tiene i file: durante le modifiche si lavora con un browser nuovo (qui è sempre così) o `serviceWorkers: 'block'`.
- `#app` è l'unica cosa che scorre: per la foto intera serve `--intera` o `t.shot(nome, true)`.
- Il 3D gira sul processore (`GL` in `lib.cjs`): la fluidità vista qui non dice niente di quella di un telefono.
- Al massimo due Chromium insieme, altrimenti i tempi si allungano e le prove falliscono per attesa.
- Nominatim (nomi dei luoghi) e alcune mappe possono essere bloccati nell'ambiente: l'app deve funzionare lo stesso, e gli errori non contano.
- **Mai provato qui = non provato**: permesso dei sensori su iPhone, audio nel casco, video su iPhone, consumo, leggibilità al sole. Dirlo al proprietario.

Alla fine: `node scripts/pulizia.mjs` toglie gli utenti di prova e i loro giri (tutto avviene sul database vero, non ce n'è un altro).
