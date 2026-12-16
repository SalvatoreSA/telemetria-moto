// Consigli di guida generati con OpenRouter (chiave in OPENROUTER_API_KEY, mai nel repository).
// Due analisi diverse: il singolo giro (nel dettaglio del giro) e l'andamento di tutti i giri
// (in homepage). L'SDK si passa da fuori: la funzione edge lo importa come "npm:@openrouter/sdk",
// lo script di prova in Node come "@openrouter/sdk".

// Modelli gratuiti in ordine di preferenza: se uno è al limite o non disponibile si prova il successivo.
// Se OpenRouter li ritira si cambiano qui (elenco: https://openrouter.ai/models, filtro "free").
export const MODELLI = [
  "google/gemma-4-31b-it:free",
  "z-ai/glm-5.3:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "google/gemma-4-26b-a4b-it:free",
];

const BASE = `Sei un istruttore esperto di guida sicura in moto su strada aperta (non in pista).
Ricevi in JSON numeri misurati dal telefono fissato al manubrio con l'app Piega.
Come leggere i dati:
- piega in gradi, misurata dal giroscopio; i massimi possono essere circa 2° più alti del vero per le vibrazioni;
- G: "frenata" è la decelerazione, "accel" l'accelerazione, "lat" la laterale in curva;
- velocità in km/h; distanze in metri o km come indicato;
Regole:
- Scrivi in italiano, dando del tu, con frasi brevi e concrete. Niente introduzioni né saluti.
- Usa solo i numeri ricevuti: non inventarne altri e non citare numeri che non ci sono.
- Non scrivere i nomi dei campi JSON (niente "g_accel_max" o "v_in"): usa parole normali e i nomi che il
  pilota vede nell'app, cioè "piega max", "G frenata max", "velocità media", "la lista Curve", "il cerchio G".
- Su strada aperta la sicurezza viene prima della velocità: non incoraggiare mai a piegare di più o
  andare più forte come obiettivo in sé; i valori sono personali, non confrontarli con piloti esperti.
- Se un dato manca o è troppo scarso per dire qualcosa, dillo in una riga invece di indovinare.
- Rispondi solo con le sezioni richieste, ognuna introdotta da "## " e il suo titolo esatto,
  con 2-4 punti elenco per sezione (righe che iniziano con "- ").`;

const GIRO = `${BASE}
Compito: analizza UN giro. Nei dati trovi il riepilogo del giro, le sue curve numerate come le vede
il pilota nell'app ("n"), e la media dei suoi giri precedenti per confronto.
Nelle curve: "corpo_gradi" positivo = il pilota sporge il corpo dentro la curva, negativo = corpo fuori;
"in_piega_frena_pct"/"in_piega_accel_pct" = quota del tempo in piega oltre 12° passata frenando o accelerando.
Sezioni, in quest'ordine:
## Il giro
Cosa dicono i numeri di questo giro, confrontati con i suoi giri precedenti se ci sono.
## Sicurezza
Momenti da guardare: frenate forti, frenate dentro la curva, ingressi veloci, differenze tra destra e
sinistra. Cita le curve per numero ("curva 12") così il pilota le ritrova.
## Prestazioni
Come ha usato frenata, ingresso, percorrenza e uscita di curva; cosa ha fatto bene.
## Prossimo giro
UN solo esercizio da fare al prossimo giro: cosa fare, dove o quando farlo, e un obiettivo misurabile
con l'app (per esempio un numero da guardare nella pagina del giro).`;

const STORICO = `${BASE}
Compito: analizza l'ANDAMENTO di tutti i giri del pilota, non un giro singolo. Nei dati trovi i
totali, il confronto tra i giri più vecchi e i più recenti, e l'elenco dei giri (dal più recente).
Qui ci sono solo i riepiloghi dei giri (niente dettaglio delle curve): non chiedere né citare altri dati.
Sezioni, in quest'ordine:
## Andamento
Come sta cambiando la sua guida nel tempo: costanza, progressi, cosa resta uguale.
## Sicurezza
Abitudini che si ripetono e che conviene correggere (per esempio frenate sempre molto forti,
squilibrio tra destra e sinistra, velocità alte).
## Prestazioni
I suoi punti forti e il limite principale che emerge da più giri.
## Da allenare
UN argomento su cui lavorare nelle prossime 2-3 uscite: perché, come allenarlo passo per passo, e
come verificare con l'app se migliora.`;

export const SEZIONI = {
  ride: ["Il giro", "Sicurezza", "Prestazioni", "Prossimo giro"],
  history: ["Andamento", "Sicurezza", "Prestazioni", "Da allenare"],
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

// Restituisce il testo e il modello che ha risposto.
// Tempi: la funzione edge viene fermata dopo circa 150 s, quindi ogni modello ha al massimo 40 s
// e dopo 90 s non se ne prova un altro (prima di questo, un modello lento bloccava tutto).
const PER_MODELLO_MS = 40_000, TOTALE_MS = 90_000;
export async function consigli(client: Client, tipo: "ride" | "history", dati: Record<string, unknown>) {
  let ultimo: ErroreCoach | null = null;
  const t0 = Date.now();
  for (const modello of MODELLI) {
    const resta = TOTALE_MS - (Date.now() - t0);
    if (resta < 10_000) break;
    try {
      return { modello, testo: await chiedi(client, modello, tipo, dati, Math.min(PER_MODELLO_MS, resta)) };
    } catch (e) {
      if (!(e instanceof ErroreCoach) || !e.riprova) throw e;
      ultimo = e;
    }
  }
  throw ultimo ?? new ErroreCoach("lento", "I modelli gratuiti non hanno risposto in tempo.", 504);
}

async function chiedi(client: Client, modello: string, tipo: "ride" | "history", dati: Record<string, unknown>, ms: number): Promise<string> {
  let r: any;
  try {
    r = await client.responses.send({
      responsesRequest: {
        model: modello,
        instructions: tipo === "ride" ? GIRO : STORICO,
        input: "Dati (JSON):\n" + JSON.stringify(dati),
        maxOutputTokens: 2500,
      },
    }, { timeoutMs: ms, retries: { strategy: "none" } });
  } catch (e: any) {
    const s = e?.statusCode ?? e?.status;
    const det = `${modello}: ${String(e?.body ?? e?.message ?? e).slice(0, 300)}`;
    console.error("OpenRouter", s, det);
    if (!s && /timeout|timed out|abort/i.test(String(e?.name) + String(e?.message)))
      throw new ErroreCoach("lento", "I modelli gratuiti non hanno risposto in tempo.", 504, true, `${modello}: tempo scaduto`);
    if (s === 401) throw new ErroreCoach("chiave_non_valida", "Chiave OpenRouter non valida o revocata.", 500);
    if (s === 402) throw new ErroreCoach("credito", "Credito OpenRouter esaurito.", 503);
    if (s === 429) throw new ErroreCoach("limite", "Limite di richieste gratuite raggiunto: riprova più tardi.", 429, true, det);
    if (s === 404 || (s >= 500 && s < 600)) throw new ErroreCoach("modello", "Modello non disponibile.", 503, true, det);
    throw new ErroreCoach("rete", `OpenRouter non raggiungibile: ${det}`);
  }
  if (!r || !("output" in r)) throw new ErroreCoach("risposta", "Risposta inattesa da OpenRouter.", 502, true);
  if (r.status !== "completed") throw new ErroreCoach("risposta", r.error?.message ?? `Risposta finita come ${r.status}`, 502, true);
  const msg = r.output.find((o: any) => o.type === "message");
  const testo = msg?.content?.find((p: any) => p.type === "output_text")?.text?.trim();
  if (!testo) throw new ErroreCoach("vuota", `Risposta vuota (${r.id}).`, 502, true);
  return testo.slice(0, 12000);
}
