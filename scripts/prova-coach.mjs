// Prova la chiamata a OpenRouter con un giro di esempio, dal computer.
// Uso: OPENROUTER_API_KEY=... node scripts/prova-coach.mjs   (la chiave non va mai nel repository)
import { OpenRouter } from "@openrouter/sdk";
import { consigli, ErroreCoach, MODELLO } from "../supabase/functions/_shared/coach-ai.ts";

const chiave = process.env.OPENROUTER_API_KEY;
if (!chiave) { console.error("Manca OPENROUTER_API_KEY: creala su https://openrouter.ai/keys"); process.exit(1); }
const esempio = {
  durata_min: 42, km: 38.5, vel_max_kmh: 118, vel_media_kmh: 55,
  piega_max_sx: 38, piega_max_dx: 31, curve: 46,
  g_frenata_max: 0.92, frenate_oltre_08g: 4, g_accel_max: 0.41, g_laterale_max: 0.78,
  giri_precedenti: { piega_max_sx: 36, piega_max_dx: 30, g_frenata_max: 0.85 },
};
try {
  console.log(`Modello: ${MODELLO}\n`);
  console.log(await consigli(new OpenRouter({ apiKey: chiave, appTitle: "Piega" }), esempio));
} catch (e) {
  console.error(e instanceof ErroreCoach ? `Errore (${e.codice}): ${e.message}` : e);
  process.exit(1);
}
