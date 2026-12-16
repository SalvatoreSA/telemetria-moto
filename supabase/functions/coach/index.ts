// Consigli di guida con l'AI: riceve il riassunto in numeri di un giro e restituisce il testo.
// Solo per utenti con accesso. Nessuna traccia GPS: solo numeri riassunti.
import { createClient } from "npm:@supabase/supabase-js@2";
import { OpenRouter } from "npm:@openrouter/sdk";
import { cors, json } from "../_shared/cors.ts";
import { caller } from "../_shared/push.ts";
import { consigli, ErroreCoach, MODELLO } from "../_shared/coach-ai.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (!(await caller(admin, req))) return json({ error: "not_authenticated" }, 401);
    const chiave = Deno.env.get("OPENROUTER_API_KEY");
    if (!chiave) return json({ error: "ai_non_configurata" }, 503);
    const b = await req.json().catch(() => null);
    if (!b || typeof b.riassunto !== "object" || JSON.stringify(b.riassunto).length > 8000)
      return json({ error: "riassunto_non_valido" }, 400);
    const client = new OpenRouter({ apiKey: chiave, httpReferer: "https://salvatoresa.github.io/telemetria-moto/", appTitle: "Piega" });
    return json({ modello: MODELLO, testo: await consigli(client, b.riassunto) });
  } catch (e) {
    if (e instanceof ErroreCoach) return json({ error: e.codice, message: e.message }, e.stato);
    console.error(e);
    return json({ error: "errore_interno" }, 500);
  }
});
