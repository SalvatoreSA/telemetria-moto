// Consigli di guida con l'AI (OpenRouter). Due richieste:
//  { tipo: "ride", ride_id, curve: {...} }  analisi di un giro (le curve le calcola l'app dalla traccia)
//  { tipo: "history" }                       analisi cumulativa di tutti i giri, calcolata qui
// Le analisi si salvano in ai_analyses e non si rifanno se i dati non sono cambiati (il piano
// gratuito ha poche richieste al giorno). La risposta è subito la riga "in corso" (202): il modello
// può metterci più di un minuto e il testo si completa in sottofondo. Mai la posizione: solo numeri.
import { createClient } from "npm:@supabase/supabase-js@2";
import { OpenRouter } from "npm:@openrouter/sdk";
import { cors, json } from "../_shared/cors.ts";
import { caller } from "../_shared/push.ts";
import { consigli, ErroreCoach, FORMATO } from "../_shared/coach-ai.ts";
import { giroInParole, medieInParole, curveInParole } from "../_shared/coach-dati.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const MAX_AL_GIORNO = 10; // analisi nuove per persona in 24 ore
const RIGA = "id, kind, ride_id, rides_count, last_ride_at, model, text, status, error, created_at, updated_at";
const COLS = "id, started_at, duration_s, moving_s, distance_m, max_speed, avg_speed, max_lean_left, max_lean_right, max_g_lat, max_g_brake, max_g_accel";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await caller(admin, req);
    if (!me) return json({ error: "not_authenticated" }, 401);
    const b = await req.json().catch(() => null);
    const tipo = b?.tipo;
    if (tipo !== "ride" && tipo !== "history") return json({ error: "richiesta_non_valida" }, 400);
    if (JSON.stringify(b).length > 20000) return json({ error: "richiesta_troppo_grande" }, 400);

    const { data: tutti } = await admin.from("rides").select(COLS).eq("owner_id", me).order("started_at", { ascending: false }).limit(80);
    // le prove (meno di 1 km o di 2 minuti in movimento) non sono giri: si ignorano
    const giri = (tutti ?? []).filter((r) => r.distance_m >= 1000 && r.moving_s >= 120);
    let dati: Record<string, unknown>, riga_ai: Record<string, unknown>;

    let gia: any = null, fine: Record<string, unknown> = {};
    if (tipo === "ride") {
      const ride = giri.find((r) => r.id === b.ride_id);
      if (!ride) return json({ error: "giro_non_trovato" }, 404);
      gia = (await admin.from("ai_analyses").select(RIGA).eq("kind", "ride").eq("ride_id", ride.id).maybeSingle()).data;
      // le analisi fatte con le istruzioni precedenti si possono rifare
      if (gia?.status === "done" && +new Date(gia.created_at) >= +new Date(FORMATO)) return json(gia);
      const prima = giri.filter((r) => r.started_at < ride.started_at).slice(0, 20);
      const cv = curveInParole(b.curve);
      dati = {
        "il giro (numeri già visibili nella pagina: non ripeterli)": giroInParole(ride),
        "media dei giri precedenti": prima.length ? medieInParole(prima) : "nessun giro precedente",
        "le curve del giro, in totale": cv?.curve ?? "non disponibili",
        "il tuo modo di fare le curve (abitudini, fase per fase)": cv?.stile ?? "non disponibile",
        "le curve più impegnate del giro (dove giudicare la tecnica; citabili come esempio)": cv?.impegnate == null ? "non disponibili" : cv.impegnate,
        "esempi da andare a vedere per frenata e ingresso (solo come esempio: la curva non si ripete)": cv?.ingresso == null ? "non disponibili" : cv.ingresso.length ? cv.ingresso : "nessuno",
        "esempi da andare a vedere per piega e uscita (solo come esempio)": cv?.uscita == null ? "non disponibili" : cv.uscita.length ? cv.uscita : "nessuno",
      };
      riga_ai = { kind: "ride", ride_id: ride.id };
    } else {
      if (giri.length < 3) return json({ error: "pochi_giri" }, 400);
      gia = (await admin.from("ai_analyses").select(RIGA).eq("kind", "history").eq("owner_id", me).maybeSingle()).data;
      if (gia?.status === "done" && +new Date(gia.created_at) >= +new Date(FORMATO) && gia.rides_count === giri.length && gia.last_ride_at && +new Date(gia.last_ride_at) === +new Date(giri[0].started_at)) return json(gia);
      const meta = Math.ceil(giri.length / 2);
      dati = {
        totali: { giri: giri.length, km: Math.round(giri.reduce((s, r) => s + r.distance_m, 0) / 1000), "dal giorno": String(giri[giri.length - 1].started_at).slice(0, 10) },
        "media dei giri più recenti": medieInParole(giri.slice(0, meta)),
        "media dei giri più vecchi": medieInParole(giri.slice(meta)),
        "i giri, dal più recente": giri.slice(0, 30).map(giroInParole),
      };
      riga_ai = { kind: "history" };
      fine = { rides_count: giri.length, last_ride_at: giri[0].started_at };
    }
    // già in corso (avviata da meno di 3 minuti): si aspetta quella
    if (gia?.status === "pending" && Date.now() - +new Date(gia.updated_at) < 180_000) return json(gia);

    const dal = new Date(Date.now() - 864e5).toISOString();
    const { count } = await admin.from("ai_analyses").select("id", { count: "exact", head: true }).eq("owner_id", me).gte("updated_at", dal);
    if ((count ?? 0) >= MAX_AL_GIORNO + (gia ? 1 : 0)) return json({ error: "limite_personale" }, 429);

    const chiave = Deno.env.get("OPENROUTER_API_KEY");
    if (!chiave) return json({ error: "ai_non_configurata" }, 503);

    // riga "in corso" subito; il testo arriva in sottofondo (la vecchia analisi resta finché non c'è la nuova)
    const avvio = { status: "pending", error: null, input: dati, updated_at: new Date().toISOString() };
    const { data: riga_db, error } = gia
      ? await admin.from("ai_analyses").update(avvio).eq("id", gia.id).select(RIGA).single()
      : await admin.from("ai_analyses").insert({ ...riga_ai, ...avvio, owner_id: me }).select(RIGA).single();
    if (error) throw error;

    const client = new OpenRouter({ apiKey: chiave, httpReferer: "https://salvatoresa.github.io/telemetria-moto/", appTitle: "Piega" });

    // Con { stream: true } la risposta è un flusso di righe JSON (una per riga) che l'app legge mentre
    // arriva: {t:"riga"} la riga in corso, {t:"pezzo", x} un pezzo di testo, {t:"dacapo"} si riparte con
    // un altro modello, {t:"fine", riga} oppure {t:"errore", error}. Se il telefono si stacca (schermo
    // spento, cambio pagina) il lavoro continua lo stesso e si salva: l'app ritrova la riga dopo.
    const flusso = b.stream === true ? new TransformStream<Uint8Array, Uint8Array>() : null;
    const scrittore = flusso?.writable.getWriter();
    const enc = new TextEncoder();
    let staccato = false;
    const manda = (o: unknown) => {
      if (!scrittore || staccato) return;
      scrittore.write(enc.encode(JSON.stringify(o) + "\n")).catch(() => { staccato = true; });
    };
    manda({ t: "riga", riga: riga_db });
    // mentre si cercano modelli liberi non arriva testo: un segnale ogni 5 s tiene aperta la connessione
    const battito = flusso ? setInterval(() => manda({ t: "attesa" }), 5000) : 0;

    const tentativi: { m: string; esito: string; s: number }[] = [];
    const lavoro = (async () => {
      try {
        const { modello, testo } = await consigli(client, tipo, dati, {
          onPezzo: (x) => manda({ t: "pezzo", x }),
          onDaCapo: () => manda({ t: "dacapo" }),
          tentativi,
        });
        const { data: finita } = await admin.from("ai_analyses").update({ status: "done", model: modello, text: testo, error: null, attempts: tentativi, ...fine, updated_at: new Date().toISOString(), created_at: new Date().toISOString() }).eq("id", riga_db.id).select(RIGA).single();
        manda({ t: "fine", riga: finita });
      } catch (e) {
        const codice = e instanceof ErroreCoach ? e.codice : "errore_interno";
        console.error("coach", codice, e instanceof ErroreCoach ? e.dettaglio : e);
        await admin.from("ai_analyses").update({ status: "error", error: codice, attempts: tentativi, updated_at: new Date().toISOString() }).eq("id", riga_db.id);
        manda({ t: "errore", error: codice });
      } finally {
        clearInterval(battito);
        if (scrittore && !staccato) await scrittore.close().catch(() => {});
      }
    })();
    // @ts-ignore EdgeRuntime esiste nelle funzioni di Supabase
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(lavoro); else if (!flusso) await lavoro;
    if (flusso) return new Response(flusso.readable, { headers: { ...cors, "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache" } });
    return json(riga_db, 202);
  } catch (e) {
    if (e instanceof ErroreCoach) return json({ error: e.codice, message: e.message, dettaglio: e.dettaglio || undefined }, e.stato);
    console.error(e);
    return json({ error: "errore_interno" }, 500);
  }
});
