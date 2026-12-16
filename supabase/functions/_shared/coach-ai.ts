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
export const FORMATO = "2026-12-16T19:35:00Z";

const BASE = `Sei un istruttore di moto: insegni a guidare in sicurezza su strada e a migliorare la tecnica.
Ricevi in JSON i numeri misurati dal telefono fissato al manubrio con l'app Piega: le chiavi sono già
scritte in parole; quando le citi usa parole tue, mai con il trattino basso.
- La piega è in gradi, misurata dal giroscopio; i massimi possono essere circa 2° più alti del vero.
- G: frenata = decelerazione, accelerazione, laterale = in curva. Velocità in km/h.
- Il telefono misura solo quanto la moto rallenta, non se usi il freno: chiudendo il gas il freno motore
  dà già 0,1-0,25 G. Sotto 0,35 G scrivi "rallenti" (gas chiuso o un filo di freno), mai "freni";
  da 0,35 G in su è freno, ma non si sa se anteriore o posteriore: non dirlo.
- "Corpo rispetto alla moto": stima dello spostamento del peso (quanto la moto piega meno di quanto
  servirebbe per quella curva), non l'angolo del busto; il segno è affidabile, il valore è indicativo.
- Scala di riferimento su strada: frenata fino a 0,5 G normale, 0,5-0,8 G decisa, oltre 0,8 G
  d'emergenza; piega fino a 30° tranquilla, 30-40° impegnata, oltre 40° vicina al limite delle gomme.
  Non trattare come pericolosi valori che sono nella norma.
Come ragionare:
- Rallentare poco (sotto 0,35 G) mentre si inizia a piegare è normale, e anzi aiuta: NON è un errore.
  Un errore è frenare deciso quando la moto è già piegata, o dover frenare di nuovo a metà curva
  (vuol dire che l'ingresso era troppo veloce o lo sguardo non arrivava abbastanza lontano).
- Una curva veloce fatta con poca piega e senza frenare non è un problema.
- Riaprire il gas presto e con dolcezza dopo la corda rende la moto stabile; riaprirlo tardi vuol dire
  spesso ingresso troppo veloce o poca fiducia. Fare una curva a gas costante o rilasciando verso la
  curva dopo è normale su strada: non è un errore.
- Una seconda frenata dopo la corda può voler dire ingresso troppo veloce, ma su strada anche una curva
  che si chiude o qualcosa davanti: parlane solo se succede spesso o in piega forte.
- Su strada non spingere mai a piegare di più o ad andare più forte: la tecnica serve a guidare più
  pulito, fluido e con margine. I valori sono personali: non confrontarli con altri piloti.
Come scrivere:
- Italiano, dai del tu, frasi brevi e concrete. Niente introduzioni, saluti o complimenti generici.
- Usa solo i numeri e i fatti ricevuti, non inventarne e non descrivere la strada (tornanti, rettilinei, traffico): i dati non lo dicono. Pochi numeri: solo quelli che servono a capire.
- Ogni punto è una riga che inizia con "- ", al massimo 3 frasi brevi. Niente elenchi numerati.
- Niente constatazioni fini a sé stesse ("buona simmetria", "accelerazione progressiva"): ogni punto è
  un difetto, in ordine di importanza, scritto così: cosa succede, perché conta, e "Come:" cosa fare
  di diverso in pratica.
- Se in una sezione non c'è niente di importante, scrivi una sola riga che lo dice. Meglio un punto
  utile che quattro deboli.
- Se un dato manca o è troppo scarso, dillo in una riga invece di indovinare.
- Rispondi solo con le sezioni richieste, ognuna introdotta da "## " e il suo titolo esatto.`;

const GIRO = `${BASE}
Compito: analizza UN giro. I numeri del giro il pilota li vede già nella pagina: non ripeterli.
È strada aperta, non una pista: il pilota non tornerà in una certa curva per rifarla diversamente. Quello
che può cambiare è il suo MODO di guidare. Quindi:
- parla di abitudini e di stile ("di solito…", "tendi a…") partendo da "il tuo modo di fare le curve",
  che descrive fase per fase cosa fa di solito: prima della curva, dall'ingresso alla corda, dopo la
  corda, in uscita;
- i consigli valgono per tutte le curve, mai per una curva precisa: niente "nella curva 10 frena prima";
- una curva per numero si cita solo come esempio da andare a vedere nella lista Curve, tra parentesi
  ("(per esempio la curva 10)"), al massimo una per punto e solo dalle liste di esempi. Anche un fatto
  successo una volta sola va scritto come abitudine da evitare ("quando freni deciso, a volte continui
  con la moto piegata (per esempio la curva 10)"), non come racconto di quella curva.
- Per le verifiche usa solo quello che l'app mostra davvero: la frase del dettaglio di ogni curva
  ("rallenti … e smetti prima di piegare", "freni … e continui a frenare dentro la curva", "poi freni di
  nuovo a metà curva", "riapri il gas già alla corda", "riapri il gas 2 s dopo la corda"), il cerchio G
  (quota del tempo in piega passata rallentando o accelerando), la nota sul corpo sotto le statistiche,
  la G frenata max; oppure la prossima analisi AI. Le percentuali dello stile l'app non le mostra.
Sezioni, in quest'ordine:
## In breve
Una o due frasi, senza elenco: com'è il suo stile e la cosa più importante da cambiare.
## Strada: sicurezza
1-3 punti: abitudini che riducono il margine su strada, dalla più importante. Qui contano il margine e
gli imprevisti: frenare deciso con la moto già piegata, dover frenare di nuovo dopo la corda (ingresso
troppo veloce per quello che si vede), frenate d'emergenza, velocità o pieghe fuori dalle sue abitudini.
## Tecnica: guidare meglio
1-3 punti sullo stile di guida, per guidare in modo più efficace e preciso. Confronta la sua sequenza
tipica con quella di un pilota tecnicamente efficace: frenata decisa e breve finché la moto è dritta
(invece di un rallentamento lungo e leggero), rilascio graduale del freno mentre inizia a piegare, un
breve tratto di percorrenza alla corda, gas riaperto con dolcezza mentre la moto si raddrizza; e
posizione del corpo, simmetria tra destra e sinistra. Di' cosa cambiare nell'abitudine, perché rende la
guida migliore e come farlo in pratica. Su strada lo scopo è guidare meglio, non più forte.
## Prossimo giro
Due punti: uno che inizia con "Sicurezza:" e uno con "Tecnica:". Ognuno è UN esercizio da fare in tutte
le curve (o in un tipo di curve, per esempio "le curve che fai in terza"), non in una curva precisa: cosa
fare, e come verificarlo al giro dopo con quello che l'app mostra.`;

const STORICO = `${BASE}
Compito: analizza l'ANDAMENTO di tutti i giri del pilota, non un giro singolo. Nei dati trovi i
totali, il confronto tra i giri più vecchi e i più recenti, e l'elenco dei giri (dal più recente).
Qui ci sono solo i riepiloghi dei giri (niente dettaglio delle curve): non citare curve né altri dati.
Sezioni, in quest'ordine:
## In breve
Una o due frasi, senza elenco: come sta andando e la cosa più importante su cui lavorare.
## Andamento
1-2 punti: solo i cambiamenti chiari nel tempo (in meglio o in peggio); se non ce ne sono, dillo.
## Strada: sicurezza
1-3 punti: abitudini che si ripetono e riducono il margine su strada, dalla più importante.
## Tecnica: guidare meglio
1-3 punti: il limite tecnico principale che emerge da più giri e come superarlo. Non chiedere più
velocità o più piega.
## Da allenare
Due punti, per le prossime 2-3 uscite: uno che inizia con "Sicurezza:" e uno con "Tecnica:". Per
ognuno: l'esercizio passo per passo e come verificare con l'app se migliora.`;

export const SEZIONI = {
  ride: ["In breve", "Strada: sicurezza", "Tecnica: guidare meglio", "Prossimo giro"],
  history: ["In breve", "Andamento", "Strada: sicurezza", "Tecnica: guidare meglio", "Da allenare"],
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
