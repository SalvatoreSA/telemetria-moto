// Dati per l'analisi AI, scritti in parole: le chiavi sono già frasi italiane, così il modello non ha
// nomi di campi da ricopiare nel testo. Le curve da citare le sceglie questo codice (al massimo 3 per
// l'ingresso e 2 per l'uscita): i modelli gratuiti, con tutte le curve davanti, le citavano quasi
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
  sec: number | null; persi: number | null; // durata del rallentamento prima della curva e km/h persi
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
    sec: num(x?.frenata_s), persi: num(x?.frenata_persi_kmh),
  })).filter((x: Curva) => x.n > 0);
}

const nome = (c: Curva) => `curva ${c.n} (${c.dx ? "destra" : "sinistra"}, ${c.piega}° alla corda)`;

// Ingresso: dove la curva si è persa (seconda frenata dopo la corda: ingresso troppo veloce o corda
// anticipata) e dove il freno è arrivato in piega (trail braking: tecnica, da guardare per il rilascio).
// Prima della guida sportiva (dic. 2026) qui si cercavano gli errori di prudenza.
function esempiIngresso(cv: Curva[]) {
  const out: { c: Curva; peso: number; testo: string }[] = [];
  for (const c of cv) {
    const pf = c.piegaFine ?? (c.dentro ? c.piega * 0.6 : 0); // vecchio formato: stima
    const pezzi: string[] = [];
    let peso = 0;
    if (c.meta != null && c.meta >= META && c.piega >= 15) {
      peso = Math.max(peso, 1 + c.meta * c.piega / 10 * Math.sqrt(c.vMin / 60));
      pezzi.push(`dopo la corda freni di nuovo (${n2(c.meta)} G) a ${c.vMin} km/h`);
    }
    if (c.g != null && c.dentro && c.g >= FRENATA_DECISA && pf >= PIEGA_FRENANDO) {
      peso = Math.max(peso, c.g * pf / 20);
      pezzi.push(`freni a ${n2(c.g)} G da ${c.daKmh ?? c.vIn} km/h e porti il freno in piega fino a ${Math.round(pf)}° (trail braking)`);
    }
    if (pezzi.length) out.push({ c, peso, testo: `${nome(c)}: ${pezzi.join("; ")}` });
  }
  return out.sort((a, b) => b.peso - a.peso).slice(0, 3).map((x) => x.testo);
}

// Le curve più impegnate (più piega, poi più velocità alla corda): su strada mostrano come guida
// quando può spingere, ed è lì che si giudica la tecnica.
function impegnate(cv: Curva[]) {
  return [...cv].sort((a, b) => (b.piega - a.piega) || (b.vMin - a.vMin)).slice(0, 5).map((c) => {
    const pezzi = [`${c.vIn}→${c.vMin}→${c.vOut} km/h (ingresso, corda, uscita)`];
    pezzi.push(c.g == null ? "senza rallentare prima" : c.g < FRENATA_DECISA ? `rallenti a ${n2(c.g)} G` : `freni a ${n2(c.g)} G${c.dentro && (c.piegaFine ?? 0) >= PIEGA_FRENANDO ? ` fino a ${Math.round(c.piegaFine!)}° di piega` : ""}`);
    if (c.meta != null && c.meta >= META) pezzi.push(`freni di nuovo dopo la corda (${n2(c.meta)} G)`);
    if (c.gas != null) pezzi.push(c.gas < 0 ? "non riapri il gas fino all'uscita" : `riapri il gas ${n1(c.gas)} s dopo la corda`);
    return `${nome(c)}: ${pezzi.join(", ")}`;
  });
}

// Uscita: dove il gas si riapre più tardi dopo la corda (curve vere, non le svolte lente).
function esempiTecnica(cv: Curva[]) {
  return cv.filter((c) => c.gas != null && c.gas >= GAS_TARDI && c.gas <= GAS_TROPPO && c.piega >= 15 && c.vMin >= 40)
    .sort((a, b) => (b.gas! - a.gas!) || (b.piega - a.piega)).slice(0, 2)
    .map((c) => `${nome(c)}: riapri il gas ${n1(c.gas!)} s dopo la corda, a ${c.vMin} km/h, ed esci a ${c.vOut} km/h`);
}

// Lo stile: come fa di solito le curve, fase per fase (prima, dall'ingresso alla corda, dopo la corda,
// uscita). È strada: le curve non si ripetono, quindi i consigli vanno sulle abitudini, non sulle curve.
function stile(cv: Curva[]) {
  const n = cv.length, pct = (k: number) => `${Math.round(k / n * 100)}%`;
  const pf = (x: Curva) => x.piegaFine ?? (x.dentro ? x.piega * 0.6 : 0);
  const leggeri = cv.filter((x) => x.g != null && x.g < FRENATA_DECISA), decise = cv.filter((x) => x.g != null && x.g >= FRENATA_DECISA);
  const tipico = (a: (number | null)[], f: (v: number) => string) => { const m = mediana(a.filter((v): v is number => v != null)); return m == null ? null : f(m); };
  const s: Record<string, unknown> = {
    "prima della curva": {
      "senza rallentare": pct(cv.filter((x) => x.g == null).length),
      "rallentando poco, sotto 0,35 G (gas chiuso o un filo di freno)": pct(leggeri.length),
      "con una frenata decisa (0,35 G o più)": pct(decise.length),
    },
  };
  if (leggeri.length >= 3) s["rallentamento leggero tipico"] = {
    "G": tipico(leggeri.map((x) => x.g), n2), "durata in secondi": tipico(leggeri.map((x) => x.sec), n1), "km/h persi": tipico(leggeri.map((x) => x.persi), (v) => String(Math.round(v))),
  };
  if (decise.length) s["frenata decisa tipica"] = {
    "G": tipico(decise.map((x) => x.g), n2), "durata in secondi": tipico(decise.map((x) => x.sec), n1), "km/h persi": tipico(decise.map((x) => x.persi), (v) => String(Math.round(v))),
    "finite prima di piegare (sotto 8°)": `${decise.filter((x) => pf(x) < PIEGA_FRENANDO).length} delle ${decise.length} frenate decise`,
    "portate in piega oltre 8° (trail braking)": `${decise.filter((x) => pf(x) >= PIEGA_FRENANDO).length} delle ${decise.length} frenate decise`,
  };
  // i rallentamenti leggeri dentro e dopo la curva non si contano: possono essere solo gas chiuso
  s["dall'ingresso alla corda"] = { "km/h persi tipici": tipico(cv.map((x) => x.vIn - x.vMin), (v) => String(Math.round(v))) };
  s["dopo la corda"] = { "curve con una nuova frenata decisa (0,35 G o più)": `${cv.filter((x) => x.meta != null && x.meta >= META).length} su ${n} curve` };
  const conGas = cv.filter((x) => x.gas != null);
  if (conGas.length) {
    const m = conGas.length, q = (k: number) => `${Math.round(k / m * 100)}%`;
    s["uscita"] = {
      "gas riaperto entro 1 s dalla corda": q(conGas.filter((x) => x.gas! >= 0 && x.gas! <= 1).length),
      "gas riaperto tra 1 e 4 s dopo la corda": q(conGas.filter((x) => x.gas! > 1 && x.gas! <= GAS_TROPPO).length),
      "a gas costante o in rilascio fino all'uscita (spesso dipende dalla strada)": q(conGas.filter((x) => x.gas! < 0 || x.gas! > GAS_TROPPO).length),
      "km/h guadagnati dalla corda all'uscita, tipici": tipico(cv.map((x) => x.vOut - x.vMin), (v) => String(Math.round(v))),
    };
  }
  s["la tua sequenza tipica, in breve"] = sequenza(cv, leggeri, decise, conGas);
  return s;
}

// Una frase che descrive la curva "tipica" del pilota: è il punto di partenza dei consigli di tecnica.
function sequenza(cv: Curva[], leggeri: Curva[], decise: Curva[], conGas: Curva[]) {
  const n = cv.length, quota = (k: number) => k / n;
  const med = (a: (number | null)[]) => mediana(a.filter((v): v is number => v != null));
  const parti: string[] = [];
  if (quota(cv.filter((x) => x.g == null).length) >= 0.5) parti.push("di solito entri in curva senza rallentare");
  else if (leggeri.length >= decise.length) {
    const g = med(leggeri.map((x) => x.g)), t = med(leggeri.map((x) => x.sec));
    parti.push(`prima delle curve di solito rallenti poco e a lungo${g != null && t != null ? ` (${n2(g)} G per ${n1(t)} s: gas chiuso o un filo di freno)` : ""}`);
  } else {
    const g = med(decise.map((x) => x.g)), t = med(decise.map((x) => x.sec));
    parti.push(`prima delle curve di solito freni deciso${g != null && t != null ? ` (${n2(g)} G per ${n1(t)} s)` : ""}`);
  }
  parti.push(decise.length ? `frenate decise in ${decise.length} su ${n} curve` : "nessuna frenata decisa");
  const persi = med(cv.map((x) => x.vIn - x.vMin));
  if (persi != null) parti.push(persi <= 3 ? "dall'ingresso alla corda la velocità resta quasi uguale" : `dall'ingresso alla corda perdi ancora circa ${Math.round(persi)} km/h`);
  if (conGas.length) {
    const presto = conGas.filter((x) => x.gas! >= 0 && x.gas! <= 1).length / conGas.length, costante = conGas.filter((x) => x.gas! < 0 || x.gas! > GAS_TROPPO).length / conGas.length;
    parti.push(costante >= 0.5 ? `in uscita di solito resti a gas costante o in rilascio (${Math.round(costante * 100)}% delle curve)` : `in uscita riapri il gas entro 1 s dalla corda nel ${Math.round(presto * 100)}% delle curve`);
  }
  return parti.join("; ");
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
    "frenate decise portate in piega (trail braking: 0,35 G o più, ancora oltre 0,3 G sopra 8° di piega)": cv.filter((x) => x.dentro && x.g != null && x.g >= FRENATA_DECISA && pf(x) >= PIEGA_FRENANDO).length,
    "curve con una seconda frenata dopo la corda (0,35 G o più)": cv.filter((x) => x.meta != null && x.meta >= META).length,
    "frenate oltre 0,6 G": cv.filter((x) => x.g != null && x.g >= 0.6).length,
    "G frenata più forte prima di una curva": cv.some((x) => x.g != null) ? n2(Math.max(...cv.filter((x) => x.g != null).map((x) => x.g!))) : null,
  };
  if (conGas.length) {
    const m = mediana(gasOk);
    out["riapertura del gas dopo la corda, secondi (valore tipico)"] = m == null ? null : r1(m);
    out["curve dove riapri il gas tra 1,5 e 4 s dopo la corda"] = gasOk.filter((g) => g >= GAS_TARDI && g <= GAS_TROPPO).length;
    out["curve fatte a gas costante o in rilascio fino all'uscita (spesso dipende dalla strada)"] = conGas.length - gasOk.filter((g) => g <= GAS_TROPPO).length;
  }
  // le app di prima mandano ancora i gradi (corpo_gradi)
  const cm = c.corpo_cm as Record<string, unknown> | null | undefined, corpo = num(c.corpo_gradi), frena = num(c.in_piega_frena_pct), accel = num(c.in_piega_accel_pct), buchi = num(c.registrazione_interrotta_s);
  if (cm && (num(cm.sinistra) != null || num(cm.destra) != null)) out["quanto si sporge in curva, cm (baricentro del corpo rispetto alla moto: positivo = dentro la curva)"] = { "a sinistra": num(cm.sinistra), "a destra": num(cm.destra), "margine, ± cm": num(cm.margine) };
  else if (corpo != null) out["corpo rispetto alla moto in curva, ° (positivo = dentro la curva, negativo = fuori)"] = corpo;
  if (frena != null) out["tempo in piega (oltre 12°) passato rallentando (gas chiuso o freno), %"] = frena;
  if (accel != null) out["tempo in piega (oltre 12°) passato accelerando, %"] = accel;
  if (buchi) out["secondi di registrazione persi"] = buchi;
  return {
    curve: out,
    stile: cv.length >= 5 ? stile(cv) : null,
    impegnate: cv.length ? impegnate(cv) : null,
    ingresso: cv.length ? esempiIngresso(cv) : null,
    uscita: conGas.length ? esempiTecnica(cv) : null,
  };
}

// Toglie i nomi con il trattino basso che dovessero scappare al modello ("frena_in_curva" → "frena in curva").
export const senzaNomiCampo = (t: string) => t.replace(/\b([A-Za-zÀ-ÿ]+(?:_[A-Za-zÀ-ÿ0-9]+)+)\b/g, (m) => m.replace(/_/g, " "));
