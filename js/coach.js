// Analisi AI: dati inviati per il singolo giro e scheda con i consigli.
// L'analisi del giro sta nel dettaglio del giro, quella cumulativa in homepage.
import * as api from './api.js';
import { $, esc, toast, fmtDate } from './ui.js';
import { curves, ggProfile, bodyLean, gaps } from './track.js';

// Le prove (meno di 1 km o di 2 minuti in movimento) non contano: stessa regola della funzione coach.
export const realRide = r => r.distance_m >= 1000 && (r.moving_s || 0) >= 120;

const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;

// Numeri sulle curve del giro (niente posizione): li calcola il telefono dalla traccia.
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
    frenate_prima_di_curva: cv.filter(c => c.brake).length,
    frenate_dentro_la_curva: cv.filter(c => c.brake?.trail).length,
    frenate_oltre_06g: cv.filter(c => c.brakeG > 0.6).length,
    in_piega_frena_pct: inLean ? Math.round(inLean.brake * 100) : null,
    in_piega_accel_pct: inLean ? Math.round(inLean.accel * 100) : null,
    corpo_gradi: body == null ? null : r1(body),
    registrazione_interrotta_s: Math.round(holes / 1000),
    curve_mostrate: pick.length,
    elenco: pick.map(({ c, n }) => ({
      n, dir: c.dir > 0 ? 'dx' : 'sx', piega: Math.round(c.lean), v_in: Math.round(c.vIn), v_min: Math.round(c.vMin), v_out: Math.round(c.vOut),
      ...(c.brake ? { frenata_g: r2(c.brakeG), frenata_da_kmh: Math.round(c.brake.v), frenata_m_prima: Math.round(c.brake.from), frena_in_curva: c.brake.trail } : {}),
    })),
  };
}

// Testo con sezioni "## Titolo" e punti "- …" → HTML (tutto passato da esc).
export function analysisHtml(text) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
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

const NOTE = '<p class="small muted ai-note">Consigli generati da un modello AI tramite OpenRouter, a partire dai soli numeri dei giri (mai la posizione). Possono sbagliare: non sostituiscono un corso di guida.</p>';

// Scheda: mostra l'analisi salvata, oppure il pulsante per chiederla.
// opts: { kind, rideId, title, intro, stale(a) → true se va rifatta, body() → dati da inviare }
export async function coachCard(box, opts) {
  const draw = (a, busy = false) => {
    const stale = a && opts.stale && opts.stale(a);
    box.innerHTML = `<div class="card ai-card">
      <div class="ai-head"><b>${esc(opts.title)}</b>${a ? `<span class="small muted">${fmtDate(a.created_at)}</span>` : ''}</div>
      ${a ? `<div class="ai-text${open ? '' : ' short'}">${analysisHtml(a.text)}</div><button class="btn sm ghost ai-more" id="aiMore">${open ? 'Mostra meno' : 'Leggi tutto'}</button>` : `<p class="small muted" style="margin:6px 0 10px">${esc(opts.intro)}</p>`}
      ${!a || stale ? `<button class="btn ${a ? '' : 'primary '}block" id="aiGo" ${busy ? 'disabled' : ''}>${busy ? 'Analisi in corso… <span id="aiSec">0</span> s' : a ? 'Aggiorna con i giri nuovi' : 'Analizza con l\'AI'}</button>` : ''}
      ${NOTE}</div>`;
    const more = $('#aiMore', box);
    if (more) more.onclick = () => { open = !open; draw(a, busy); };
    const b = $('#aiGo', box);
    if (b) b.onclick = async () => {
      draw(a, true);
      // contatore: l'AI gratuita può metterci un minuto, così si vede che sta lavorando
      const t0 = Date.now(), tick = setInterval(() => { const el = $('#aiSec', box); if (el) el.textContent = Math.round((Date.now() - t0) / 1000); else clearInterval(tick); }, 1000);
      try { open = true; draw(await api.requestAnalysis(await opts.body())); }
      catch (e) { toast(e.message, 4500); open = false; draw(a); }
      finally { clearInterval(tick); }
    };
  };
  let a = null, open = false;
  try { a = await api.aiAnalysis(opts.kind, opts.rideId || null); } catch {}
  draw(a);
}
