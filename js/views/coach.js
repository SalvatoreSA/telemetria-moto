// Il coach in pagina: la sezione nel giro (scheda Guida), la riga in Home e la pagina «Il tuo coach», che risponde a una domanda sola: che
// cosa alleno, e sta funzionando? I conti sono in js/coach.js, le parole in js/coach-say.js. Funziona anche senza rete.
import * as api from '../api.js';
import { $, esc, sheet, fmt1, fmtInt, fmtDate, curvesText, emptyBox, waitBox, I, isComputer } from '../ui.js';
import { nav, topbar } from '../app.js';
import { $t } from '../i18n.js';
import { decode } from '../track.js';
import { COACH_V, SKILLS, ORDER, realRide, coachNotes, program, judge, join, sides, changes, rideCoach } from '../coach.js';
import { SAY, KIND, STATE, stateKey, val, partText, headline, aimText, outcome, way, sideText, rhythmText, changeText } from '../coach-say.js';

// ------------------------------------------------------------------ gli appunti dei propri giri
const FILL = 12;                          // giri salvati senza appunti (prima della v46): quanti rileggerne in una volta
// Dal più vecchio, solo giri veri con qualcosa da dire: [{ id, title, started_at, coach }]
export async function coachList() {
  const [got, pending] = await Promise.all([api.coachRides(), api.myPending()]), all = api.withPending(got, pending).filter(realRide), todo = all.filter(r => !r.pending && r.coach?.v !== COACH_V).slice(0, FILL), done = [];
  for (const r of todo) try {
    const t = await api.readRide(r.id); if (!t?.track) continue;
    r.coach = coachNotes(decode(t.track)); done.push({ id: r.id, coach: r.coach });
    await new Promise(w => setTimeout(w, 0));             // un giro per volta: la pagina resta viva
  } catch { break; }                                       // senza rete si va avanti con quelli che ci sono
  if (done.length) api.saveCoach(done).catch(() => {});
  return all.filter(r => r.coach?.v === COACH_V && r.coach.m).reverse();
}

// ------------------------------------------------------------------ disegni
const TOP = { frenata: 0.8 }, X = (key, v, W) => 2 + Math.max(0, Math.min(1, v / (TOP[key] || 1))) * (W - 4);
// La riga di un'abilità: da zero a tutto, la zona buona in verde, la fascia del margine, dove si è (nero) e com'è di solito (tacca sottile);
// goal: l'obiettivo, una bandierina
export function skillStrip(key, { v, lo, hi, usual, goal } = {}) {
  const W = 240, H = 20, k = SKILLS[key], x = q => X(key, q, W).toFixed(1), one = (TOP[key] || 1) / (key === 'frenata' ? 8 : 10); let s = '';
  for (let q = 0; q <= (TOP[key] || 1) + 1e-9; q += one) s += `<line x1="${x(q)}" x2="${x(q)}" y1="${Math.round(q / one) % 5 ? 9 : 6}" y2="14" stroke="var(--tick)" vector-effect="non-scaling-stroke"/>`;
  s += k.up ? `<rect x="${x(k.good)}" y="14" width="${(W - 2 - x(k.good)).toFixed(1)}" height="3" fill="var(--ok)"/>` : `<rect x="2" y="14" width="${(x(k.good) - 2).toFixed(1)}" height="3" fill="var(--ok)"/>`;
  if (v != null && hi != null) s += `<rect x="${x(lo)}" y="7" width="${(x(hi) - x(lo)).toFixed(1)}" height="6" fill="var(--text)" opacity=".16"/>`;
  if (usual != null) s += `<line x1="${x(usual)}" x2="${x(usual)}" y1="4" y2="17" stroke="var(--tick2)" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  if (goal != null) s += `<path d="M${x(goal)} 18V1l6 2.6-6 2.6" fill="var(--ok)" stroke="var(--ok)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
  if (v != null) s += `<line x1="${x(v)}" x2="${x(v)}" y1="2" y2="18" stroke="var(--text)" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
  return `<svg class="kstrip" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${s}</svg>`;
}
// Lo stesso indicatore giro dopo giro: un punto col suo margine per ogni giro, la zona buona, l'obiettivo tratteggiato. pts: [{ v, lo, hi, at }]
function trackChart(key, pts, goal) {
  const k = SKILLS[key], W = 320, H = 132, L = 34, R = 8, T = 8, B = 20, top = Math.min(TOP[key] || 1, Math.max(k.up ? k.good * 1.25 : k.good * 2, ...pts.map(p => Math.min(p.hi, p.v * 1.4 + 0.05)), goal || 0)), y = v => T + (1 - Math.min(1, v / top)) * (H - T - B), step = (W - L - R) / Math.max(4, pts.length), x = i => L + (i + 0.5) * step, one = [0.05, 0.1, 0.2, 0.25, 0.5].find(q => top / q <= 4.5) || 0.5;
  let s = `<rect x="${L}" y="${k.up ? T : y(k.good)}" width="${W - L - R}" height="${k.up ? y(k.good) - T : H - B - y(k.good)}" fill="var(--ok)" opacity=".12"/>`;
  for (let v = 0; v <= top + 1e-9; v += one) s += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)"/><text x="${L - 5}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${key === 'frenata' ? fmt1(v) : fmtInt(v * 100)}</text>`;
  if (goal != null) s += `<line x1="${L}" x2="${W - R}" y1="${y(goal).toFixed(1)}" y2="${y(goal).toFixed(1)}" stroke="var(--ok)" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  s += `<polyline points="${pts.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--tick2)" stroke-width="1.5"/>`;
  pts.forEach((p, i) => { const last = i === pts.length - 1; s += `<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${y(p.hi).toFixed(1)}" y2="${y(p.lo).toFixed(1)}" stroke="var(--text)" stroke-width="5" opacity=".16"/><rect x="${(x(i) - (last ? 5 : 3.5)).toFixed(1)}" y="${(y(p.v) - (last ? 5 : 3.5)).toFixed(1)}" width="${last ? 10 : 7}" height="${last ? 10 : 7}" fill="var(--text)"/>`; });
  [0, pts.length - 1].forEach((i, n) => { if (n && pts.length < 2) return; s += `<text x="${x(i).toFixed(1)}" y="${H - 5}" text-anchor="${pts.length < 2 ? 'middle' : n ? 'end' : 'start'}" dx="${pts.length < 2 ? 0 : n ? 14 : -14}">${esc(fmtDate(pts[i].at, false))}</text>`; });
  return `<svg class="ktrack" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc($t`${SAY[key].name}, giro dopo giro: ${pts.map(p => val(key, p.v)).join(', ')}`)}">${s}</svg>`;
}
const history = (L, key) => L.map(r => { const c = r.coach.m[key] && join(r.coach.m[key]), j = c && judge(key, c); return c && c[0] >= 4 ? { v: c[1], n: c[0], at: r.started_at, ...(j.hi != null ? { lo: j.lo, hi: j.hi } : { lo: c[1], hi: c[1] }) } : null; }).filter(Boolean);

// una riga: il nome e che cosa si conta, dove cade sulla scala, il numero col giudizio
const row = (p, { state = p.state, usual, note } = {}) => { const st = stateKey(p.key, state); return `<button class="item skill" data-sk="${p.key}"><div class="grow"><div class="t">${SAY[p.key].name}</div><div class="s wrap">${SAY[p.key].unit}${note ? ` · ${note}` : ''}</div>${skillStrip(p.key, { v: p.v, lo: p.lo, hi: p.hi, usual })}</div><div class="k"><b>${val(p.key, p.v)}</b><small class="kst ${st}">${STATE[st]}</small></div></button>`; };
// le curve da andare a vedere: un tocco apre quella curva nella scheda Curve
const curveBtns = (title, I_) => `<div class="chips cvs"><span>${title}</span>${I_.map(i => `<button class="chip" data-cv="${i}" aria-label="${$t`Curva ${i + 1}`}">${i + 1}</button>`).join('')}</div>`;

// Un'abilità in dettaglio. p: come in rideCoach o judge; now: l'esercizio in corso; pts: la sua storia; open(i): apre una curva del giro
function skillSheet(p, { now, pts = [], open, text } = {}) {
  const s = SAY[p.key], here = now?.key === p.key, w = here ? now.way % s.ways.length : 0;
  sheet(`<h2>${s.name}</h2><p>${text || partText(p)}</p>${skillStrip(p.key, { v: p.v, lo: p.lo, hi: p.hi, usual: p.was, goal: here ? now.goal : null })}
    <p class="small muted">${[p.l != null && p.r != null ? $t`A sinistra ${val(p.key, p.l)}, a destra ${val(p.key, p.r)}.` : '', p.was != null ? $t`Tacca grigia: com'è di solito, ${val(p.key, p.was)}.` : '', $t`In verde la zona buona, da ${val(p.key, SKILLS[p.key].good)} ${SKILLS[p.key].up ? $t('in su') : $t('in giù')}.`].filter(Boolean).join(' ')}</p>
    ${open && p.bad?.length ? curveBtns($t('Curve da rivedere'), p.bad) + (p.best?.length ? curveBtns($t('Venute bene'), p.best) : '') : ''}
    ${pts.length > 1 ? `<h3>${$t('Giro dopo giro')}</h3>${trackChart(p.key, pts, here ? now.goal : null)}` : ''}
    <dl class="say"><div><dt>${$t('Che cosa guardo')}</dt><dd>${s.what}</dd></div><div><dt>${$t('Perché conta')}</dt><dd>${s.why}</dd></div></dl>
    <h3>${$t('Come si allena')}</h3><dl class="say ways">${s.ways.map(([t, d], i) => `<div${here && i === w ? ' class="on"' : ''}><dt>${t}${here && i === w ? ` <span class="pill">${$t('adesso')}</span>` : ''}</dt><dd>${d}</dd></div>`).join('')}</dl>`, (el, close) => {
    el.querySelectorAll('[data-cv]').forEach(b => b.onclick = () => { close(); open(+b.dataset.cv); });
  });
}
const help = () => sheet(`<h2>${$t('Come ragiona il coach')}</h2><dl class="say">${[
  [$t('Conta, non indovina'), $t('Sono calcoli fatti sul telefono, senza intelligenza artificiale e senza rete. Gli stessi dati danno sempre la stessa risposta.')],
  [$t('Guarda le curve impegnate'), $t('Quelle in cui pieghi più di metà di quanto fai quando spingi, sopra i 25 km/h. Una curva fatta piano non è un errore.')],
  [$t('Divide la curva in tre'), $t('La discesa in piega, la percorrenza e l\'uscita. Di ognuna misura che cosa fanno la moto e il gas.')],
  [$t('Dice «ti limita» solo se è sicuro'), $t('Tre curve su dieci possono essere un caso. Il giudizio arriva quando i numeri lo rendono probabile almeno all\'80%, mettendo insieme questo giro e gli ultimi cinque.')],
  [$t('Un esercizio alla volta'), $t('Con un obiettivo vicino. È raggiunto quando ci stai dentro per due giri di fila. Se dopo quattro giri non si muove niente cambia il modo di allenarlo.')],
  [$t('Che cosa non sa'), $t('Il traffico, l\'asfalto, dove guardi, e se freni davanti o dietro. Se una riga non torna con quello che ricordi, fidati di quello che ricordi.')],
].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`);

const kout = x => `<p class="kout ${x.how}"><span>${outcome(x)}</span></p>`;
// L'esercizio in corso: che cosa provare, dove si è, dove si vuole arrivare e com'è andata (last). v: il valore più recente
function trainHtml(now, v, { title = $t('Da allenare'), last, foot = '' } = {}) {
  const [t, d] = way(now);
  return `<div class="train"><small>${title}</small><h4>${SAY[now.key].name}</h4><p><b>${t}.</b> ${d}</p>${skillStrip(now.key, { v, goal: now.goal })}<p>${aimText(now, v)}</p>${last ? kout(last) : ''}${foot}</div>`;
}

// ------------------------------------------------------------------ nel giro (scheda Guida)
// o: { ride, samples, cv, sc, open(i) apre una curva, alive() la pagina è ancora questa }
export async function rideCoachBox(box, o) {
  const draw = (past, L) => {
    const R = rideCoach(o.samples, o.cv, o.sc, past), P = R.parts, link = `<a href="#/coach">${$t('Tutti i giri')}</a>`; if (!box.isConnected) return;
    const say = [...R.sides || [], ...(R.sides?.length ? [] : R.usualSides || [])].slice(0, 2).map(sideText); if (R.rhythm) say.push(rhythmText(R.rhythm));
    const used = R.study?.n, now = R.now, cur = now && P.find(p => p.key === now.key), going = now && R.last?.key === now.key;      // going: quello di prima continua
    box.innerHTML = `<h3 class="mh"><span>${$t('Il coach')}</span>${past.length ? link : ''}</h3>
      <p class="first">${headline(R)}</p>
      ${R.last?.how === 'done' ? kout(R.last) : ''}
      ${now ? trainHtml(now, now.track.at(-1)?.v ?? now.base, { title: going ? $t('Continua ad allenare') : R.last ? $t('Il prossimo esercizio') : undefined, last: going ? R.last : null, foot: cur?.bad.length ? curveBtns($t('Curve da rivedere'), cur.bad) : '' }) : R.n >= 8 ? `<p>${P.some(p => p.here === 'bad') ? $t('In un giro solo può essere la strada, o il traffico. Se si ripete diventa un esercizio.') : $t('Nessun limite che si ripete: niente da correggere, per ora.')}</p>` : ''}
      ${P.length && R.n >= 3 ? `<div class="list one skills">${P.filter(p => p.n).map(p => row(p, { state: p.here === 'few' ? p.state : p.here, usual: p.was, note: p.was != null ? $t`di solito ${val(p.key, p.was)}` : '' })).join('')}</div>` : ''}
      ${say.length || R.kinds?.length > 1 ? `<div class="ksay">${say.map(t => `<p>${t}</p>`).join('')}${R.kinds?.length > 1 ? `<div class="kinds3" role="table" aria-label="${esc($t('Curva per tipo'))}">${R.kinds.map(q => `<div role="row"><span role="cell"><b>${KIND[q.k][0]}</b> ${KIND[q.k][1]}</span><span role="cell">${curvesText(q.n)}</span><span role="cell">${fmtInt(q.top)}°</span><span role="cell">${q.vote != null ? $t`voto ${fmt1(q.vote)}` : ''}</span></div>`).join('')}</div>` : ''}</div>` : ''}
      <p class="small muted">${used ? $t`Su ${curvesText(used)} impegnate, delle ${R.all} misurate.` + ' ' : ''}<button class="lnk" data-how>${$t('Come ragiona')}</button></p>`;
    box.querySelector('[data-how]').onclick = help;
    box.querySelectorAll('[data-cv]').forEach(b => b.onclick = () => o.open(+b.dataset.cv));
    box.querySelectorAll('[data-sk]').forEach(b => b.onclick = () => { const p = P.find(q => q.key === b.dataset.sk); skillSheet(p, { now, open: o.open, pts: history([...L, ...(R.notes ? [{ coach: R.notes, started_at: o.ride.started_at }] : [])], p.key) }); });
  };
  // subito coi soli dati di questo giro; quelli di prima arrivano dopo, e il confronto con loro
  const real = realRide(o.ride); draw([], []);
  if (!real) return;
  const L = (await coachList().catch(() => [])).filter(r => r.id !== o.ride.id && r.started_at < o.ride.started_at); if (o.alive() && L.length) draw(L.map(r => r.coach), L);
}

// ------------------------------------------------------------------ in Home: l'esercizio in corso, in una riga
export async function homeCoach(box, alive) {
  const L = await coachList().catch(() => null); if (!alive() || !box.isConnected) return;
  const head = `<h3 class="mh"><span>${$t('Il tuo coach')}</span><a href="#/coach">${$t('Apri')}</a></h3>`;
  if (!L?.length) { box.innerHTML = ''; return; }
  const P = program(L.map(r => r.coach)), now = P.now, v = now && (now.track.at(-1)?.v ?? now.base);
  box.innerHTML = head + (now ? `<a class="item skill" href="#/coach"><div class="grow"><div class="s">${$t('Da allenare')}</div><div class="t">${SAY[now.key].name} · ${way(now)[0]}</div>${skillStrip(now.key, { v, goal: now.goal })}<div class="s wrap">${aimText(now, v)}</div></div></a>`
    : `<a class="item" href="#/coach"><div class="grow"><div class="t wrap">${$t('Nessun limite che si ripete')}</div><div class="s wrap">${$t`Letti ${L.length} giri, curva per curva.`}</div></div>${I.next}</a>`);
}

// ------------------------------------------------------------------ la pagina
export async function viewCoach(app) {
  let L = null, why = null;
  const shell = body => { app.innerHTML = `<div class="page narrow coachp">${topbar($t('Il tuo coach'), '#/')}${body}</div>${nav('coach')}`; };
  const quick = await api.coachRides().catch(e => { why = e; return null; });
  if (quick?.some(r => realRide(r) && r.coach?.v !== COACH_V)) shell(waitBox($t('Leggo i tuoi giri, curva per curva…')));
  try { L = await coachList(); } catch (e) { why = e; }
  if (!L) throw why;
  if (!L.length) return shell(emptyBox(quick?.some(realRide) ? $t('Nei tuoi giri non ci sono ancora curve abbastanza impegnate da giudicare: ne servono qualcuna con più di 13° di piega, sopra i 25 km/h.') : $t('Il coach legge i tuoi giri curva per curva, e dice che cosa allenare. Comincia dal primo giro vero, più lungo di un chilometro.'), isComputer() ? '' : `<a class="btn primary go" href="#/registra"><span>${$t('Inizia un giro')}</span>${I.go}</a>`));
  const N = L.map(r => r.coach), P = program(N), now = P.now, near = N.slice(-6), w = near.map((_, i) => 0.75 ** (near.length - 1 - i)), curvesN = N.reduce((s, x) => s + x.n, 0);
  const J = ORDER.map(key => { const c = join(near.map(x => (x.m[key] ? join(x.m[key]) : null)), w), side = s => { const q = join(near.map(x => x.m[key]?.[s]), w); return q && q[0] >= 4 ? q[1] : null; }; return { ...judge(key, c), l: side(0), r: side(1), here: null }; }).filter(j => j.n >= 1);
  const S = sides(near), C = changes(N), pts = now ? history(L, now.key) : [], v = now && (now.track.at(-1)?.v ?? now.base), when = i => fmtDate(L[i].started_at, false);
  const past = P.log.filter(x => x.how === 'done').reverse();
  shell(`
    ${now ? `<div class="hero paper khero"><div class="lbl">${$t('Esercizio in corso')}</div><div class="big">${SAY[now.key].name}</div><p>${now.back ? $t('L\'avevi messa a posto, ed è tornata.') + ' ' : ''}${aimText(now, v)}</p>${pts.length ? trackChart(now.key, pts, now.goal) : ''}</div>
      ${P.last && P.last.key === now.key ? kout(P.last) : past.length && past[0].to === N.length - 1 ? `<p class="kout done"><span>${$t`${SAY[past[0].key].name}: obiettivo raggiunto. Si passa ad altro.`}</span></p>` : ''}
      <h3>${$t('Che cosa provare')}</h3><p class="first"><b>${way(now)[0]}.</b> ${way(now)[1]}</p><p class="small muted"><button class="lnk" id="kmore">${$t('Perché conta, e altri modi')}</button></p>`
    : `<div class="hero paper khero"><div class="lbl">${$t('Esercizio in corso')}</div><div class="big">${$t('Nessuno')}</div><p>${curvesN < 8 ? $t`Per ora ${curvesText(curvesN)} impegnate: per un giudizio ne servono almeno 8.` : $t('Nessun limite che si ripete. Il coach torna a dire la sua appena qualcosa cambia.')}</p></div>`}
    <h3 class="mh"><span>${$t('Com\'è la tua guida')}</span><small>${L.length > 1 ? $t`ultimi ${near.length} giri` : $t('un giro')}</small></h3>
    <div class="list one skills">${J.map(j => row(j, { note: j.state === 'few' ? $t`ne ha viste ${fmtInt(j.n)}` : '' })).join('')}</div>
    <h3>${$t('Destra e sinistra')}</h3>${S.length ? S.map(q => `<p>${sideText(q)}</p>`).join('') : `<p>${$t('Uguali, entro l\'errore di misura.')}</p>`}
    ${L.length >= 4 ? `<h3>${$t('Che cosa è cambiato')}</h3>${C.length ? C.map(q => `<p class="kout ${q.good ? 'better' : 'worse'}"><span>${changeText(q)}</span></p>`).join('') : `<p>${$t('Fra i primi giri e gli ultimi niente di più grande del caso.')}</p>`}` : ''}
    ${past.length ? `<h3>${$t('Già messi a posto')}</h3><div class="list one">${past.map(x => `<button class="item" data-sk="${x.key}"><div class="grow"><div class="t">${SAY[x.key].name}</div><div class="s wrap">${$t`Da ${val(x.key, x.base)} a ${val(x.key, x.track.at(-1).v)}, fra ${when(x.from)} e ${when(x.to)}`}</div></div>${I.next}</button>`).join('')}</div>` : ''}
    <p class="note small">${L.length === 1 ? $t`Un giro letto, ${curvesText(curvesN)} impegnate.` : $t`${L.length} giri letti, ${curvesText(curvesN)} impegnate.`} <button class="lnk" id="khow">${$t('Come ragiona')}</button></p>`);
  const open = key => { const j = J.find(q => q.key === key) || { key, state: 'few', n: 0, v: null }; skillSheet(j, { now, pts: history(L, key), text: j.v == null ? $t('Nessuna curva in cui guardarlo, negli ultimi giri.') : partText({ ...j, here: j.state }) }); };
  app.querySelectorAll('[data-sk]').forEach(b => b.onclick = () => open(b.dataset.sk));
  $('#khow').onclick = help; if ($('#kmore')) $('#kmore').onclick = () => open(now.key);
}
