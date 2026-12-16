// Consigli di guida generati con OpenRouter (chiave in OPENROUTER_API_KEY, mai nel repository).
// Due analisi diverse: il singolo giro (nel dettaglio del giro) e l'andamento di tutti i giri
// (in homepage). L'SDK si passa da fuori: la funzione edge lo importa come "npm:@openrouter/sdk",
// lo script di prova in Node come "@openrouter/sdk".

// Modelli gratuiti in ordine di preferenza: se uno è al limite o non disponibile si prova il successivo.
// Se OpenRouter li ritira si cambiano qui (elenco: https://openrouter.ai/models, filtro "free").
// I modelli gratuiti sono spesso "rate-limited upstream" (il fornitore è occupato): più ce ne sono,
// più è facile trovarne uno libero. "openrouter/free" sceglie da solo un modello gratuito libero
// (anche piccoli, quindi è l'ultima riserva).
export const MODELLI = [
  "google/gemma-4-31b-it:free",
  "z-ai/glm-5.3:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3.5-lightning:free",
  "openrouter/free",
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

// Tempi: il lavoro in sottofondo della funzione edge viene fermato dopo circa 150 s:
// dopo 125 s non si prova un altro modello.
const TOTALE_MS = 125_000;

// Restituisce il testo e il modello che ha risposto. Il testo arriva a pezzi (streaming):
// onPezzo riceve ogni pezzo appena il modello lo scrive; onDaCapo dice che si ricomincia con un altro
// modello (quello prima si è fermato a metà), quindi il testo mostrato finora va buttato.
export type Ascolto = { onPezzo?: (t: string) => void; onDaCapo?: () => void };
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
    try {
      const testo = await chiedi(client, modello, tipo, dati, resta, (t) => { scritto = true; ascolto.onPezzo?.(t); });
      return { modello, testo };
    } catch (e) {
      if (!(e instanceof ErroreCoach) || !e.riprova) throw e;
      ultimo = e;
    }
  }
  throw ultimo ?? new ErroreCoach("lento", "I modelli gratuiti non hanno risposto in tempo.", 504);
}

// Tempi del singolo modello: deve iniziare a scrivere entro PRIMO_MS e finire entro "ms".
const PRIMO_MS = 35_000;
async function chiedi(client: Client, modello: string, tipo: "ride" | "history", dati: Record<string, unknown>, ms: number, pezzo: (t: string) => void): Promise<string> {
  const ac = new AbortController();
  let iniziato = false;
  const tFine = setTimeout(() => ac.abort(), ms);
  const tPrimo = setTimeout(() => { if (!iniziato) ac.abort(); }, Math.min(PRIMO_MS, ms));
  let testo = "";
  try {
    let flusso: any;
    try {
      flusso = await client.responses.send({
        responsesRequest: {
          model: modello,
          instructions: tipo === "ride" ? GIRO : STORICO,
          input: "Dati (JSON):\n" + JSON.stringify(dati),
          maxOutputTokens: 2500,
          stream: true,
        },
      }, { retries: { strategy: "none" }, fetchOptions: { signal: ac.signal } });
    } catch (e: any) {
      throw errore(e, modello, ac.signal.aborted);
    }
    try {
      for await (const ev of flusso) {
        if (ev?.type === "response.output_text.delta" && ev.delta) {
          iniziato = true;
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
    clearTimeout(tPrimo);
  }
  testo = testo.trim();
  if (!testo) throw new ErroreCoach("vuota", `Risposta vuota da ${modello}.`, 502, true);
  return testo.slice(0, 12000);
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
