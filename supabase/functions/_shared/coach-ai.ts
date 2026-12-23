// Consigli di guida generati con OpenRouter (chiave in OPENROUTER_API_KEY, mai nel repository).
// Due analisi diverse: il singolo giro (nel dettaglio del giro) e l'andamento di tutti i giri
// (in homepage). L'SDK si passa da fuori: la funzione edge lo importa come "npm:@openrouter/sdk",
// lo script di prova in Node come "@openrouter/sdk".

import { senzaNomiCampo } from "./coach-dati.ts";

// Modelli gratuiti in ordine di preferenza: se uno è al limite o non disponibile si prova il successivo.
// Se OpenRouter li ritira si cambiano qui (elenco: https://openrouter.ai/models, filtro "free").
// I modelli gratuiti sono spesso "rate-limited upstream" (il fornitore è occupato): più ce ne sono,
// più è facile trovarne uno libero. "openrouter/free" sceglie da solo un modello gratuito libero
// (anche piccoli, quindi è l'ultima riserva).
export const MODELLI = [
  "nvidia/nemotron-3-ultra-550b-a55b:free", // il più affidabile nelle prove: ragiona prima di scrivere
  "google/gemma-4-31b-it:free",
  "z-ai/glm-5.3:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3.5-lightning:free",
  "openrouter/free",
];

// Data delle istruzioni attuali: le analisi salvate prima si possono rifare (l'app mostra il pulsante).
// Va cambiata quando si cambiano le istruzioni o i dati in modo che le analisi vecchie non vadano più bene.
// 18/12/2026: istruzioni orientate alla guida sportiva (prima erano impostate sulla prudenza).
export const FORMATO = "2026-12-18T20:00:00Z";

const BASE = `Sei un istruttore di guida sportiva in moto, di quelli che fanno corsi in pista e su strada:
aiuti il pilota a guidare più forte e più pulito, con una tecnica migliore in frenata, in piega e in uscita.
Ricevi in JSON i numeri misurati dal telefono fissato al manubrio con l'app Piega: le chiavi sono già
scritte in parole; quando le citi usa parole tue, mai con il trattino basso.
Cosa sono i numeri:
- La piega è in gradi, misurata dal giroscopio; i massimi possono essere circa 1-2° più alti del vero.
- G: frenata = decelerazione, accelerazione, laterale = in curva. Velocità in km/h.
- Il telefono misura solo quanto la moto rallenta, non se usi il freno: chiudendo il gas il freno motore
  dà già 0,1-0,25 G. Sotto 0,35 G scrivi "rallenti" (gas chiuso o un filo di freno), mai "freni";
  da 0,35 G in su è freno, ma non si sa se anteriore o posteriore: non dirlo.
- "Quanto si sporge": stima di quanti centimetri il baricentro del corpo sta all'interno della curva
  rispetto alla moto, col suo margine. Testa e spalle dentro sono 4-6 cm, mezza sella fuori circa 12.
  Positivo = corpo dentro la curva (la moto piega meno a parità di velocità). Una differenza fra destra e
  sinistra sotto i 4 cm non vuol dire niente. Su strada basta portare dentro testa e spalle: non consigliare
  di uscire dalla sella.
- Riferimenti con gomme stradali: frenata 0,5-0,8 G buona, 0,8-1 G da pilota esperto; piega 30-40°
  sportiva, oltre 40° alta. Una frenata "decisa e breve" vale più di un rallentamento lungo e leggero.
La strada:
- È strada aperta, non una pista: non tutte le curve si possono fare in modo sportivo (traffico,
  visibilità, fondo, incroci). Una curva fatta piano, a gas costante o con poca piega non è un errore e
  non va commentata. Giudica la tecnica soprattutto sulle curve più impegnate (più piega, più velocità,
  frenate decise): sono quelle che mostrano come guida quando può spingere.
- Non descrivere la strada (tornanti, rettilinei, traffico): i dati non la dicono.
Come ragiona un pilota sportivo (usalo per giudicare):
- Frenata: forte e breve con la moto dritta, poi rilascio graduale del freno mentre la moto entra in
  piega (trail braking). Portare un po' di freno in piega è tecnica, non un errore, se il rilascio è
  progressivo. Rallentare a lungo e piano prima della curva vuol dire tempo perso e moto poco caricata
  davanti.
- Dover frenare di nuovo dopo la corda vuol dire ingresso sbagliato (troppo veloce o corda anticipata) o
  sguardo corto: la curva si perde lì.
- Gas: si riapre appena la moto ha preso la direzione, intorno alla corda, con dolcezza e poi sempre di
  più mentre la moto si raddrizza. Gas riaperto tardi = uscita lenta. Restare a lungo a gas chiuso in
  piega (moto "in folle" tra freno e gas) scarica la gomma posteriore e rende la moto pigra.
- Cerchio G: un pilota efficace passa dalla frenata alla curva e dalla curva all'accelerazione senza
  buchi (combina freno e piega in ingresso, piega e gas in uscita); tanto tempo in piega senza né
  frenare né accelerare vuol dire transizioni lente.
- Simmetria: se da un lato pieghi o vai molto meno, lì c'è margine da guadagnare.
- Più piega non è un obiettivo in sé: a parità di velocità, meno piega (corpo dentro) è meglio.
Come scrivere:
- Italiano, dai del tu, frasi brevi e concrete, tono da istruttore: diretto, tecnico, motivante.
  Niente introduzioni, saluti o complimenti generici.
- Usa solo i numeri e i fatti ricevuti, non inventarne. Pochi numeri: solo quelli che servono a capire.
- Ogni punto è una riga che inizia con "- ", al massimo 3 frasi brevi. Niente elenchi numerati.
- Niente constatazioni fini a sé stesse ("buona simmetria", "accelerazione progressiva"): ogni punto è
  una cosa da migliorare, in ordine di quanto rende, scritta così: cosa fai, cosa ti costa (velocità in
  uscita, tempo, stabilità della moto), e "Come:" cosa fare di diverso in pratica.
- Se in una sezione non c'è niente di importante, scrivi una sola riga che lo dice. Meglio un punto
  utile che quattro deboli.
- Se un dato manca o è troppo scarso, dillo in una riga invece di indovinare.
- Rispondi solo con le sezioni richieste, ognuna introdotta da "## " e il suo titolo esatto.`;

const GIRO = `${BASE}
Compito: analizza UN giro. I numeri del giro il pilota li vede già nella pagina: non ripeterli.
Su strada il pilota non tornerà in una certa curva per rifarla: quello che può cambiare è il suo MODO
di guidare. Quindi:
- parla di abitudini e di stile ("di solito…", "tendi a…") partendo da "il tuo modo di fare le curve",
  che descrive fase per fase cosa fa di solito: prima della curva, dall'ingresso alla corda, dopo la
  corda, in uscita;
- i consigli valgono per tutte le curve, mai per una curva precisa: niente "nella curva 10 frena dopo";
- una curva per numero si cita solo come esempio da andare a vedere nella lista Curve, tra parentesi
  ("(per esempio la curva 10)"), al massimo una per punto e solo dalle liste di esempi.
- Per le verifiche usa solo quello che l'app mostra davvero: la frase del dettaglio di ogni curva
  ("rallenti … e smetti prima di piegare", "freni … e continui a frenare dentro la curva", "poi freni di
  nuovo a metà curva", "riapri il gas già alla corda", "riapri il gas 2 s dopo la corda"), il cerchio G
  (quota del tempo in piega passata rallentando o accelerando), "Quanto ti sporgi" nella scheda Guida,
  la G frenata max e la piega delle curve; oppure la prossima analisi AI. Le percentuali dello stile
  l'app non le mostra.
Sezioni, in quest'ordine:
## In breve
Una o due frasi, senza elenco: com'è il suo stile e la cosa che gli farebbe guadagnare di più.
## Frenata e ingresso
1-3 punti su come arriva alla curva e ci entra: quanto e quanto a lungo frena o rallenta, se porta
il freno in piega e come lo rilascia, se deve correggere dopo la corda. Confronta con la sequenza di un
pilota sportivo: frenata forte e breve, rilascio graduale in inserimento.
## Piega e uscita
1-3 punti su percorrenza e uscita: quando riapre il gas, quanto tempo resta in piega senza né
frenare né accelerare, velocità guadagnata in uscita, posizione del corpo, differenza tra destra e
sinistra.
## Prossimo giro
Due punti, ognuno UN esercizio da fare in tutte le curve impegnate (o in un tipo di curve, per esempio
"le curve che fai in terza"), non in una curva precisa: cosa fare, e "Verifica:" come vedere al giro
dopo con quello che l'app mostra se è migliorato.`;

const STORICO = `${BASE}
Compito: analizza l'ANDAMENTO di tutti i giri del pilota, non un giro singolo. Nei dati trovi i
totali, il confronto tra i giri più vecchi e i più recenti, e l'elenco dei giri (dal più recente).
Qui ci sono solo i riepiloghi dei giri (niente dettaglio delle curve): non citare curve né altri dati.
I massimi di un giro dipendono molto dalla strada fatta quel giorno: guarda le tendenze su più giri,
non il singolo valore.
Sezioni, in quest'ordine:
## In breve
Una o due frasi, senza elenco: come sta crescendo come pilota e la cosa più importante su cui lavorare.
## Andamento
1-2 punti: solo i cambiamenti chiari nel tempo (frenate più forti, più piega, più G laterale, lati più
simmetrici, o il contrario); se non ce ne sono, dillo.
## Cosa ti limita
1-3 punti: il limite tecnico principale che emerge da più giri (frenata poco sfruttata, un lato più
debole, G laterale lontana da quella che la piega permetterebbe, accelerazione timida) e come superarlo.
## Da allenare
Due punti, per le prossime 2-3 uscite: per ognuno l'esercizio passo per passo e "Verifica:" come
vedere con l'app se migliora.`;

export const SEZIONI = {
  ride: ["In breve", "Frenata e ingresso", "Piega e uscita", "Prossimo giro"],
  history: ["In breve", "Andamento", "Cosa ti limita", "Da allenare"],
};

export class ErroreCoach extends Error {
  codice: string;
  stato: number;
  riprova: boolean;   // vale la pena provare con un altro modello
  dettaglio: string;  // risposta di OpenRouter, per capire cosa è successo
  constructor(codice: string, messaggio: string, stato = 502, riprova = false, dettaglio = "") {
    super(messaggio);
    this.codice = codice;
    this.stato = stato;
    this.riprova = riprova;
    this.dettaglio = dettaglio;
  }
}

type Client = { responses: { send: (r: unknown, o?: unknown) => Promise<any> } };

// Tempi: il lavoro in sottofondo della funzione edge viene fermato dopo circa 150 s:
// dopo 125 s non si prova un altro modello.
const TOTALE_MS = 125_000;

// Restituisce il testo e il modello che ha risposto. Il testo arriva a pezzi (streaming):
// onPezzo riceve ogni pezzo appena il modello lo scrive; onDaCapo dice che si ricomincia con un altro
// modello (quello prima si è fermato a metà), quindi il testo mostrato finora va buttato.
export type Ascolto = { onPezzo?: (t: string) => void; onDaCapo?: () => void; tentativi?: { m: string; esito: string; s: number }[] };
export async function consigli(client: Client, tipo: "ride" | "history", dati: Record<string, unknown>, ascolto: Ascolto = {}) {
  let ultimo: ErroreCoach | null = null, scritto = false;
  const t0 = Date.now();
  // due giri: se al primo sono tutti occupati, dopo una breve pausa spesso qualcuno si è liberato
  const giri = [...MODELLI, "pausa", ...MODELLI];
  for (const modello of giri) {
    const resta = TOTALE_MS - (Date.now() - t0);
    if (resta < 10_000) break;
    if (modello === "pausa") { await new Promise((r) => setTimeout(r, 8000)); continue; }
    if (scritto) ascolto.onDaCapo?.();
    scritto = false;
    const tm = Date.now(), nota = (esito: string) => ascolto.tentativi?.push({ m: modello, esito, s: Math.round((Date.now() - tm) / 1000) });
    try {
      const testo = await chiedi(client, modello, tipo, dati, resta, (t) => { scritto = true; ascolto.onPezzo?.(t); });
      nota("ok");
      return { modello, testo };
    } catch (e) {
      nota(e instanceof ErroreCoach ? e.codice : "errore");
      if (!(e instanceof ErroreCoach) || !e.riprova) throw e;
      ultimo = e;
    }
  }
  throw ultimo ?? new ErroreCoach("lento", "I modelli gratuiti non hanno risposto in tempo.", 504);
}

// Tempi del singolo modello: si scarta se resta muto per MUTO_MS (nessun evento: né ragionamento né
// testo; i modelli che ragionano possono metterci un minuto prima di scrivere) o se supera "ms".
const MUTO_MS = 50_000;
async function chiedi(client: Client, modello: string, tipo: "ride" | "history", dati: Record<string, unknown>, ms: number, pezzo: (t: string) => void): Promise<string> {
  const ac = new AbortController();
  const tFine = setTimeout(() => ac.abort(), ms);
  let tMuto = setTimeout(() => ac.abort(), Math.min(MUTO_MS, ms));
  const vivo = () => { clearTimeout(tMuto); tMuto = setTimeout(() => ac.abort(), MUTO_MS); };
  let testo = "";
  try {
    let flusso: any;
    try {
      flusso = await client.responses.send({
        responsesRequest: {
          model: modello,
          instructions: tipo === "ride" ? GIRO : STORICO,
          input: "Dati (JSON):\n" + JSON.stringify(dati),
          // i modelli che ragionano spendevano tutto il limite nel ragionamento e non scrivevano niente:
          // ragionamento breve e più spazio (il limite conta ragionamento + testo)
          maxOutputTokens: 8000,
          reasoning: { effort: "low" },
          stream: true,
        },
      }, { retries: { strategy: "none" }, fetchOptions: { signal: ac.signal } });
    } catch (e: any) {
      throw errore(e, modello, ac.signal.aborted);
    }
    try {
      vivo();
      for await (const ev of flusso) {
        vivo();
        if (ev?.type === "response.output_text.delta" && ev.delta) {
          testo += ev.delta;
          pezzo(ev.delta);
        } else if (ev?.type === "error" || ev?.type === "response.failed") {
          const m = ev?.message ?? ev?.response?.error?.message ?? ev?.type;
          throw new ErroreCoach(/rate|429/i.test(String(m)) ? "limite" : "risposta", String(m).slice(0, 200), 502, true, `${modello}: ${m}`);
        } else if (ev?.type === "response.completed" || ev?.type === "response.incomplete") break;
      }
    } catch (e: any) {
      if (e instanceof ErroreCoach) throw e;
      throw errore(e, modello, ac.signal.aborted);
    }
  } finally {
    clearTimeout(tFine);
    clearTimeout(tMuto);
  }
  testo = testo.trim();
  if (!testo) throw new ErroreCoach("vuota", `Risposta vuota da ${modello}.`, 502, true);
  return senzaNomiCampo(testo).slice(0, 12000);
}

function errore(e: any, modello: string, scaduto: boolean): ErroreCoach {
  const s = e?.statusCode ?? e?.status;
  const det = `${modello}: ${String(e?.body ?? e?.message ?? e).slice(0, 300)}`;
  console.error("OpenRouter", s, det);
  if (scaduto || (!s && /timeout|timed out|abort/i.test(String(e?.name) + String(e?.message))))
    return new ErroreCoach("lento", "I modelli gratuiti non hanno risposto in tempo.", 504, true, `${modello}: tempo scaduto`);
  if (s === 401) return new ErroreCoach("chiave_non_valida", "Chiave OpenRouter non valida o revocata.", 500);
  if (s === 402) return new ErroreCoach("credito", "Credito OpenRouter esaurito.", 503);
  if (s === 429) return new ErroreCoach("limite", "Limite di richieste gratuite raggiunto: riprova più tardi.", 429, true, det);
  if (s === 404 || (s >= 500 && s < 600)) return new ErroreCoach("modello", "Modello non disponibile.", 503, true, det);
  return new ErroreCoach("rete", `OpenRouter non raggiungibile: ${det}`, 502, true, det);
}
