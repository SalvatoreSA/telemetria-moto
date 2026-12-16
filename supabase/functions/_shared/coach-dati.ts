// Dati per l'analisi AI, scritti in parole: le chiavi sono già frasi italiane, così il modello non ha
// nomi di campi da ricopiare nel testo. Le curve da citare le sceglie questo codice (al massimo 3 per
// la sicurezza e 2 per la tecnica): i modelli gratuiti, con tutte le curve davanti, le citavano quasi
// tutte e prendevano per errori anche le cose normali.
// Usato dalla funzione coach e dallo script di prova (scripts/prova-coach.mjs).

const r1 = (v: number) => Math.round(v * 10) / 10, r2 = (v: number) => Math.round(v * 100) / 100;
const media = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const mediana = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
// numeri come li vede il pilota: virgola decimale
const n1 = (v: number) => String(r1(v)).replace(".", ",");
const n2 = (v: number) => r2(v).toFixed(2).replace(".", ",");
const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : null);

// soglie (G e gradi)
// Il telefono misura solo quanto si rallenta: chiudendo il gas il freno motore dà già 0,1-0,25 G, quindi
// sotto FRENATA_DECISA si parla di "rallentare" (gas chiuso o un filo di freno), mai di "frenare".
const FRENATA_DECISA = 0.35; // da qui in su è quasi sicuramente freno
const PIEGA_FRENANDO = 8;    // piega con rallentamento ancora sopra 0,3 G oltre la quale la frenata conta come "in piega"
const GAS_TARDI = 1.5;       // secondi dalla corda alla riapertura del gas
const GAS_TROPPO = 4;        // oltre: la curva è fatta a gas costante, non è un gas riaperto tardi
const META = FRENATA_DECISA; // seconda frenata dopo la corda (sotto può essere solo gas chiuso)

export function giroInParole(r: any) {
  return {
    data: String(r.started_at).slice(0, 10),
    km: r1(r.distance_m / 1000),
    minuti: Math.round((r.moving_s || r.duration_s) / 60),
    "velocità media km/h": Math.round(r.avg_speed),
    "velocità max km/h": Math.round(r.max_speed),
    "piega max a sinistra °": Math.round(r.max_lean_left),
    "piega max a destra °": Math.round(r.max_lean_right),
    "G frenata max": r2(r.max_g_brake),
    "G accelerazione max": r2(r.max_g_accel),
    "G laterale max": r2(r.max_g_lat),
  };
}

export function medieInParole(rs: any[]) {
  const m = (k: string) => media(rs.map((r) => r[k]));
  return {
    giri: rs.length,
    "km in media": r1(m("distance_m") / 1000),
    "velocità media km/h": Math.round(m("avg_speed")),
    "velocità max km/h": Math.round(m("max_speed")),
    "piega max a sinistra °": r1(m("max_lean_left")),
    "piega max a destra °": r1(m("max_lean_right")),
    "G frenata max": r2(m("max_g_brake")),
    "G accelerazione max": r2(m("max_g_accel")),
    "G laterale max": r2(m("max_g_lat")),
  };
}

type Curva = {
  n: number; dx: boolean; piega: number; vIn: number; vMin: number; vOut: number;
  g: number | null; daKmh: number | null; dentro: boolean; piegaFine: number | null; meta: number | null; gas: number | null; // gas -1: mai
};

// l'app manda solo numeri sulle curve: si tengono i campi attesi, nient'altro.
// Accetta anche il formato delle versioni precedenti dell'app (frena_in_curva, niente gas).
function leggiCurve(c: any): Curva[] {
  if (!Array.isArray(c?.elenco)) return [];
  return c.elenco.slice(0, 60).map((x: any) => ({
    n: num(x?.n) ?? 0, dx: x?.dir !== "sx", piega: num(x?.piega) ?? 0,
    vIn: num(x?.v_in) ?? 0, vMin: num(x?.v_min) ?? 0, vOut: num(x?.v_out) ?? 0,
    g: num(x?.frenata_g), daKmh: num(x?.frenata_da_kmh), dentro: !!(x?.frena_dentro ?? x?.frena_in_curva),
    piegaFine: num(x?.piega_fine_frenata), meta: num(x?.frenata_meta_g), gas: num(x?.gas_s),
  })).filter((x: Curva) => x.n > 0);
}

const nome = (c: Curva) => `curva ${c.n} (${c.dx ? "destra" : "sinistra"}, ${c.piega}° alla corda)`;

// Sicurezza: frenate decise ancora in piega, seconde frenate a metà curva, frenate molto forti.
function daGuardare(cv: Curva[]) {
  const out: { c: Curva; peso: number; testo: string }[] = [];
  for (const c of cv) {
    const pf = c.piegaFine ?? (c.dentro ? c.piega * 0.6 : 0); // vecchio formato: stima
    const pezzi: string[] = [];
    let peso = 0;
    if (c.g != null && c.dentro && c.g >= FRENATA_DECISA && pf >= PIEGA_FRENANDO) {
      peso = Math.max(peso, c.g * pf / 10 * Math.sqrt((c.daKmh ?? c.vIn) / 60)); // conta anche la velocità
      pezzi.push(`entri a ${c.vIn} km/h, freni a ${n2(c.g)} G partendo da ${c.daKmh ?? c.vIn} km/h e rallenti ancora oltre 0,3 G a ${Math.round(pf)}° di piega`);
    } else if (c.g != null && c.g >= 0.6) {
      peso = Math.max(peso, c.g);
      pezzi.push(`frenata molto forte prima della curva: ${n2(c.g)} G partendo da ${c.daKmh ?? c.vIn} km/h`);
    }
    if (c.meta != null && c.meta >= META && c.piega >= 15) {
      peso = Math.max(peso, c.meta * c.piega / 10 * Math.sqrt(c.vMin / 60) + 0.1);
      pezzi.push(`dopo la corda freni di nuovo (${n2(c.meta)} G) a ${c.vMin} km/h`);
    }
    if (pezzi.length) out.push({ c, peso, testo: `${nome(c)}: ${pezzi.join("; ")}` });
  }
  return out.sort((a, b) => b.peso - a.peso).slice(0, 3).map((x) => x.testo);
}

// Tecnica: dove il gas si riapre più tardi dopo la corda (curve vere, non le svolte lente).
function esempiTecnica(cv: Curva[]) {
  return cv.filter((c) => c.gas != null && c.gas >= GAS_TARDI && c.gas <= GAS_TROPPO && c.piega >= 15 && c.vMin >= 40)
    .sort((a, b) => (b.gas! - a.gas!) || (b.piega - a.piega)).slice(0, 2)
    .map((c) => `${nome(c)}: riapri il gas ${n1(c.gas!)} s dopo la corda, a ${c.vMin} km/h, ed esci a ${c.vOut} km/h`);
}

export function curveInParole(c: any) {
  if (!c || typeof c !== "object") return null;
  const cv = leggiCurve(c);
  const dx = cv.filter((x) => x.dx), sx = cv.filter((x) => !x.dx);
  const conGas = cv.filter((x) => x.gas != null), gasOk = conGas.filter((x) => x.gas! >= 0).map((x) => x.gas!);
  const pf = (x: Curva) => x.piegaFine ?? (x.dentro ? x.piega * 0.6 : 0);
  const out: Record<string, unknown> = {
    "curve con più di 12° di piega": cv.length || num(c.totale),
    "a destra": dx.length, "a sinistra": sx.length,
    "piega media in curva a destra °": dx.length ? r1(media(dx.map((x) => x.piega))) : null,
    "piega media in curva a sinistra °": sx.length ? r1(media(sx.map((x) => x.piega))) : null,
    "curve senza rallentare prima": cv.filter((x) => x.g == null).length,
    "ingressi rallentando mentre inizi a piegare, sotto 0,35 G (gas chiuso o un filo di freno: normale)": cv.filter((x) => x.dentro && x.g != null && (x.g < FRENATA_DECISA || pf(x) < PIEGA_FRENANDO)).length,
    "frenate decise che continuano in piega (0,35 G o più, ancora oltre 0,3 G sopra 8° di piega)": cv.filter((x) => x.dentro && x.g != null && x.g >= FRENATA_DECISA && pf(x) >= PIEGA_FRENANDO).length,
    "curve con una seconda frenata dopo la corda (0,35 G o più)": cv.filter((x) => x.meta != null && x.meta >= META).length,
    "frenate oltre 0,6 G": cv.filter((x) => x.g != null && x.g >= 0.6).length,
  };
  if (conGas.length) {
    const m = mediana(gasOk);
    out["riapertura del gas dopo la corda, secondi (valore tipico)"] = m == null ? null : r1(m);
    out["curve dove riapri il gas tra 1,5 e 4 s dopo la corda"] = gasOk.filter((g) => g >= GAS_TARDI && g <= GAS_TROPPO).length;
    out["curve fatte a gas costante o in rilascio fino all'uscita (spesso dipende dalla strada)"] = conGas.length - gasOk.filter((g) => g <= GAS_TROPPO).length;
  }
  const corpo = num(c.corpo_gradi), frena = num(c.in_piega_frena_pct), accel = num(c.in_piega_accel_pct), buchi = num(c.registrazione_interrotta_s);
  if (corpo != null) out["corpo rispetto alla moto in curva, ° (positivo = dentro la curva, negativo = fuori)"] = corpo;
  if (frena != null) out["tempo in piega (oltre 12°) passato rallentando (gas chiuso o freno), %"] = frena;
  if (accel != null) out["tempo in piega (oltre 12°) passato accelerando, %"] = accel;
  if (buchi) out["secondi di registrazione persi"] = buchi;
  return {
    curve: out,
    sicurezza: cv.length ? daGuardare(cv) : null,
    tecnica: conGas.length ? esempiTecnica(cv) : null,
  };
}

// Toglie i nomi con il trattino basso che dovessero scappare al modello ("frena_in_curva" → "frena in curva").
export const senzaNomiCampo = (t: string) => t.replace(/\b([A-Za-zÀ-ÿ]+(?:_[A-Za-zÀ-ÿ0-9]+)+)\b/g, (m) => m.replace(/_/g, " "));
