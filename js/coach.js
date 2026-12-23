// Analisi AI: dati inviati per il singolo giro e scheda con i consigli.
// L'analisi del giro sta nel dettaglio del giro, quella cumulativa in homepage.
import * as api from './api.js';
import { $, esc, toast, fmtDate } from './ui.js';
import { curves, ggProfile, bodyLean, gaps, curveBrakes, reopenAfter } from './track.js';

// Le prove (meno di 1 km o di 2 minuti in movimento) non contano: stessa regola della funzione coach.
export const realRide = r => r.distance_m >= 1000 && (r.moving_s || 0) >= 120;

const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;

// Numeri sulle curve del giro (niente posizione): li calcola il telefono dalla traccia, con le
// stesse funzioni del dettaglio curva della pagina del giro. Quali curve citare lo decide la
// funzione coach (supabase/functions/coach): qui solo i numeri.
export function rideCurveSummary(samples, cv = curves(samples)) {
  const side = d => cv.filter(c => c.dir === d);
  const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  const dx = side(1), sx = side(-1);
  const inLean = ggProfile(samples).inLean, body = bodyLean(samples);
  const holes = gaps(samples).reduce((a, g) => a + g.ms, 0);
  // al massimo 60 curve: se sono di più si tengono le più piegate e le frenate più forti
  let pick = cv.map((c, k) => ({ c, n: k + 1 }));
  if (pick.length > 60) {
    const score = x => x.c.lean / 45 + x.c.brakeG / 0.6;
    pick = pick.sort((a, b) => score(b) - score(a)).slice(0, 60).sort((a, b) => a.n - b.n);
  }
  return {
    totale: cv.length, a_destra: dx.length, a_sinistra: sx.length,
    piega_media_dx: r1(mean(dx.map(c => c.lean))), piega_media_sx: r1(mean(sx.map(c => c.lean))),
    in_piega_frena_pct: inLean ? Math.round(inLean.brake * 100) : null,
    in_piega_accel_pct: inLean ? Math.round(inLean.accel * 100) : null,
    corpo_gradi: body == null ? null : r1(body),
    registrazione_interrotta_s: Math.round(holes / 1000),
    elenco: pick.map(({ c, n }) => {
      const br = curveBrakes(samples, c), gas = reopenAfter(samples, c);
      return {
        n, dir: c.dir > 0 ? 'dx' : 'sx', piega: Math.round(c.lean), v_in: Math.round(c.vIn), v_min: Math.round(c.vMin), v_out: Math.round(c.vOut),
        ...(br.entry ? { frenata_g: r2(br.entry.g), frenata_da_kmh: Math.round(br.entry.v), frena_dentro: br.entry.inside, piega_fine_frenata: Math.round(br.entry.lean), frenata_s: r1(br.entry.sec), frenata_persi_kmh: Math.round(br.entry.drop) } : {}),
        ...(br.mid ? { frenata_meta_g: r2(br.mid.g) } : {}),
        gas_s: gas == null ? -1 : r1(gas), // -1: non riapre il gas in uscita
      };
    }),
  };
}

// Testo con sezioni "## Titolo" e punti "- …" → HTML (tutto passato da esc).
export function analysisHtml(text) {
  // nomi con il trattino basso scappati al modello → parole; "Come:", "Verifica:" (e "Sicurezza:", "Tecnica:" delle analisi vecchie) in grassetto
  const inline = s => esc(s.replace(/\b([A-Za-zÀ-ÿ]+(?:_[A-Za-zÀ-ÿ0-9]+)+)\b/g, m => m.replace(/_/g, ' ')))
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\. )(Sicurezza:|Tecnica:|Come:|Verifica:)/g, '$1<b>$2</b>');
  let html = '', list = false;
  const close = () => { if (list) { html += '</ul>'; list = false; } };
  for (const raw of String(text).split('\n')) {
    const l = raw.trim();
    if (!l) { close(); continue; }
    const h = l.match(/^#{1,4}\s*(.+)$/);
    if (h) { close(); html += `<h4>${inline(h[1].replace(/\*\*/g, ''))}</h4>`; continue; }
    const li = l.match(/^[-*•]\s+(.+)$/) || l.match(/^\d+[.)]\s+(.+)$/);
    if (li) { if (!list) { html += '<ul>'; list = true; } html += `<li>${inline(li[1])}</li>`; continue; }
    close(); html += `<p>${inline(l)}</p>`;
  }
  close();
  return html;
}

// testo che sta arrivando, col cursore in fondo all'ultima riga (segnaposto invisibile, poi sostituito)
const liveHtml = t => analysisHtml(t + '\u2063').replace('\u2063', '<span class="ai-caret"></span>');

const NOTE = '<p class="small muted ai-note">Consigli generati da un modello AI tramite OpenRouter, a partire dai soli numeri dei giri (mai la posizione). Possono sbagliare: non sostituiscono un istruttore in carne e ossa.</p>';

// Scheda: mostra l'analisi salvata, oppure il pulsante per chiederla. Se l'analisi è "in corso"
// (la genera la funzione in sottofondo) rilegge ogni 4 s e conta i secondi: la si ritrova anche
// tornando sulla pagina più tardi.
// opts: { kind, rideId, title, intro, stale(a) → true se va rifatta, body() → dati da inviare }
const FORMATO = '2026-12-18T20:00:00Z'; // come FORMATO in supabase/functions/_shared/coach-ai.ts
const WAIT_MAX = 200; // secondi: oltre, la funzione è stata fermata senza scrivere il risultato
export async function coachCard(box, opts) {
  let a = null, open = false, timer = null, failed = '', live = null; // live: testo che sta arrivando
  const since = x => Math.max(0, Math.round((Date.now() - new Date(x.updated_at).getTime()) / 1000));
  const pending = () => a && a.status === 'pending' && since(a) < WAIT_MAX;
  const draw = () => {
    if (!box.isConnected) return stop();
    const busy = pending();
    const err = failed || (a && a.status === 'error' ? api.aiErrText(a.error) : a && a.status === 'pending' && !busy ? api.aiErrText('lento') : '');
    // fatta con le istruzioni precedenti all'AI: si può rifare (stessa data della funzione coach)
    const old = a && a.text && a.status === 'done' && new Date(a.created_at) < new Date(FORMATO);
    const stale = a && a.text && (old || (opts.stale && opts.stale(a)));
    if (live != null && busy) {
      // il testo compare man mano che il modello lo scrive
      box.innerHTML = `<div class="card ai-card"><div class="ai-head"><b>${esc(opts.title)}</b><span class="small muted">sta scrivendo…</span></div>
        <div class="ai-text" id="aiLive">${liveHtml(live)}</div>${NOTE}</div>`;
      return;
    }
    const showBtn = !busy && (!a || !a.text || stale || err);
    // in home, finché non è stata chiesta, è una riga sola: il pulsante nero lì è «Inizia un giro»
    if (opts.compact && !busy && !err && !(a && a.text)) {
      box.innerHTML = `<h3>${esc(opts.title)}</h3><div class="item"><div class="grow"><div class="s wrap">${esc(opts.intro)}</div></div><button class="btn sm" id="aiGo">Chiedi l'analisi</button></div>`;
      $('#aiGo', box).onclick = ask; return;
    }
    box.innerHTML = `<div class="card ai-card">
      <div class="ai-head"><b>${esc(opts.title)}</b>${a && a.text ? `<span class="small muted">${fmtDate(a.created_at)}</span>` : ''}</div>
      ${a && a.text ? `<div class="ai-text${open ? '' : ' short'}">${analysisHtml(a.text)}</div><button class="btn sm ghost ai-more" id="aiMore">${open ? 'Mostra meno' : 'Leggi tutto'}</button>` : busy ? '' : `<p class="small muted" style="margin:6px 0 10px">${esc(opts.intro)}</p>`}
      ${busy ? `<p class="small ai-wait"><span class="spin"></span><span>Analisi in corso… <b id="aiSec">${since(a)}</b> s. Con l'AI gratuita può volerci un paio di minuti: puoi anche uscire e tornare più tardi.</span></p>` : ''}
      ${err ? `<p class="small ai-err">${esc(err)}</p>` : ''}
      ${showBtn ? `<button class="btn ${a && a.text ? '' : 'primary '}block" id="aiGo">${err ? 'Riprova' : a && a.text ? (old ? 'Rifai con la nuova analisi' : 'Aggiorna con i giri nuovi') : 'Analizza con l\'AI'}</button>` : ''}
      ${NOTE}</div>`;
    const more = $('#aiMore', box);
    if (more) more.onclick = () => { open = !open; draw(); };
    const b = $('#aiGo', box);
    if (b) b.onclick = ask;
  };
  const ask = async e => {
    e.currentTarget.disabled = true; failed = ''; live = null;
    let raf = 0;
    const paint = () => { raf = 0; const el = $('#aiLive', box); if (el) el.innerHTML = liveHtml(live); else draw(); };
    try {
      const fin = await api.requestAnalysis(await opts.body(), {
        riga: r => { a = r; draw(); watch(); },
        pezzo: x => { live = (live || '') + x; if (!raf) raf = requestAnimationFrame(paint); },
        dacapo: () => { live = ''; },
      });
      if (fin) { a = fin; open = true; }
    } catch (er) { failed = er.message; if (a && a.status === 'pending') a = { ...a, status: 'error' }; }
    live = null; stop(); draw(); watch();
  };
  const stop = () => { clearInterval(timer); timer = null; };
  // finché è in corso: secondi a ogni secondo, riga dal database ogni 4 s
  const watch = () => {
    stop();
    if (!pending()) return;
    let n = 0;
    timer = setInterval(async () => {
      if (!box.isConnected) return stop();
      const el = $('#aiSec', box);
      if (el) el.textContent = since(a);
      if (++n % 4 || live != null) return;
      try { const r = await api.aiAnalysisNow(opts.kind, opts.rideId || null); if (r) a = r; } catch {}
      if (!pending()) { stop(); if (a.status === 'done') { open = true; api.changed(); } draw(); }
    }, 1000);
  };
  try { a = await api.aiAnalysis(opts.kind, opts.rideId || null); } catch {}
  draw(); watch();
}
