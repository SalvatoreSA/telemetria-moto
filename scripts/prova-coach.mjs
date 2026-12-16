// Prova la chiamata a OpenRouter con un andamento di esempio (analisi cumulativa), dal computer.
// Uso: OPENROUTER_API_KEY=... node scripts/prova-coach.mjs   (la chiave non va mai nel repository)
import { OpenRouter } from "@openrouter/sdk";
import { consigli, ErroreCoach } from "../supabase/functions/_shared/coach-ai.ts";

const chiave = process.env.OPENROUTER_API_KEY;
if (!chiave) { console.error("Manca OPENROUTER_API_KEY: creala su https://openrouter.ai/keys"); process.exit(1); }
// andamento di esempio (stessa forma che prepara la funzione edge)
const g = (data, km, vm, sx, dx, fr) => ({ data, km, min: Math.round(km / vm * 60), vel_media: vm, vel_max: vm + 50, piega_max_sx: sx, piega_max_dx: dx, g_frenata_max: fr, g_accel_max: 0.38, g_lat_max: 0.7 });
const giri = [g('2026-12-14', 41, 56, 39, 31, 0.92), g('2026-12-07', 35, 52, 37, 30, 0.88), g('2026-11-30', 52, 58, 36, 29, 0.95), g('2026-11-22', 28, 49, 33, 27, 0.81)];
const esempio = { totali: { giri: 4, km: 156, dal: '2026-11-22' }, giri };
try {
  const { modello, testo } = await consigli(new OpenRouter({ apiKey: chiave, appTitle: "Piega" }), "history", esempio);
  console.log(`Modello: ${modello}\n\n${testo}`);
} catch (e) {
  console.error(e instanceof ErroreCoach ? `Errore (${e.codice}): ${e.message} ${e.dettaglio}` : e);
  process.exit(1);
}
