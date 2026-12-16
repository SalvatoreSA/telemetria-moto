// Consigli di guida generati con OpenRouter (chiave in OPENROUTER_API_KEY, mai nel repository).
// L'SDK si passa da fuori: la funzione edge lo importa come "npm:@openrouter/sdk",
// lo script di prova in Node come "@openrouter/sdk".

// Modello gratuito; se OpenRouter lo ritira si cambia qui (elenco: https://openrouter.ai/models).
export const MODELLO = "google/gemma-4-31b-it:free";

const ISTRUZIONI = `Sei un istruttore di guida in moto su strada. Ricevi i numeri di un giro registrato
dal telefono (piega misurata dal giroscopio, forze G, velocità). Rispondi in italiano, breve e concreto,
con quattro sezioni: "Analisi", "Sicurezza", "Prestazioni", "Da praticare" (un solo argomento, con un
esercizio preciso e un obiettivo misurabile). Basati solo sui numeri ricevuti, non inventarne altri.
Su strada aperta la sicurezza viene prima della velocità.`;

export class ErroreCoach extends Error {
  codice: string;
  stato: number;
  constructor(codice: string, messaggio: string, stato = 502) {
    super(messaggio);
    this.codice = codice;
    this.stato = stato;
  }
}

type Client = { responses: { send: (r: unknown) => Promise<any> } };

export async function consigli(client: Client, riassunto: Record<string, unknown>): Promise<string> {
  let r: any;
  try {
    r = await client.responses.send({
      responsesRequest: {
        model: MODELLO,
        instructions: ISTRUZIONI,
        input: "Numeri del giro (JSON):\n" + JSON.stringify(riassunto),
        maxOutputTokens: 1200,
      },
    });
  } catch (e: any) {
    const s = e?.statusCode ?? e?.status;
    if (s === 401) throw new ErroreCoach("chiave_non_valida", "Chiave OpenRouter non valida o revocata.", 500);
    if (s === 402) throw new ErroreCoach("credito", "Credito OpenRouter esaurito.", 503);
    if (s === 429) throw new ErroreCoach("limite", "Limite di richieste gratuite raggiunto: riprova più tardi.", 429);
    if (s === 404) throw new ErroreCoach("modello", `Modello ${MODELLO} non disponibile.`, 503);
    throw new ErroreCoach("rete", `OpenRouter non raggiungibile: ${e?.message ?? e}`);
  }
  if (!r || !("output" in r)) throw new ErroreCoach("risposta", "Risposta inattesa da OpenRouter.");
  if (r.status !== "completed") throw new ErroreCoach("risposta", r.error?.message ?? `Risposta finita come ${r.status}`);
  const msg = r.output.find((o: any) => o.type === "message");
  const testo = msg?.content?.find((p: any) => p.type === "output_text")?.text?.trim();
  if (!testo) throw new ErroreCoach("vuota", `Risposta vuota (${r.id}).`);
  return testo;
}
