// La pagina di un giro. In alto i massimi, poi la mappa con la piega di tutto il giro, sempre in vista; sotto,
// quattro schede: Curve (una per una), Guida (cerchio G, voto, tempo in piega, gomma, analisi), Strada (foto, strade
// belle, meteo), Confronto (fino a due altri giri). Vale per i propri giri, per quelli condivisi e per chi
// apre un link senza account. Le schede si disegnano alla prima apertura.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, sheet, fmtKm, fmtDur, fmtDate, fmtInt, fmt1, fmt2, I, countUp, afterPaint, leanStrip, isComputer, confirmBox } from '../ui.js';
import { nav, topbar, refresh } from '../app.js';
import { decode, cumulative, thin, bodyLean, gaps, curves, matchTracks, reopenAfter, curveBrakes, bestStretch, leanTime, heldMax } from '../track.js';
import { rideScore, leanTrust } from '../score.js';
import { makeMap, coloredTrack, METRICS, dotIcon, legendControl, GRADIENT } from '../map.js';
import { lineChart, ggChart, leanRibbon } from '../charts.js';
import { idb } from '../idb.js';
import { coachCard, rideCurveSummary, realRide } from '../coach.js';
import { loadRoads, roadsOf, roadName, CATALOG_V } from '../roads.js';
import { rideLine } from '../route.js';
import { fetchWeather, weatherText, WEATHER_CREDIT } from '../weather.js';
import { tyreHtml } from '../tyre.js';
import { shotInfo, placeShot, shrink, PHOTO_MAX } from '../photos.js';
import { roadItem, fillShapes, follow, reviewBox } from './explore.js';
import { pickCompare, shareSheet, moreSheet } from './ride-sheets.js';

// Il telefono misura solo quanto si rallenta: chiudendo il gas il freno motore dà già 0,1-0,25 G.
// Da 0,35 G in su è quasi sicuramente freno (non si sa se anteriore o posteriore).
const BRAKE_G = 0.35;
const TABS = [['curve', 'Curve'], ['guida', 'Guida'], ['strada', 'Strada'], ['confronto', 'Confronto']];
// colori dei giri affiancati: gli stessi del replay 3D, più scuri perché qui il foglio è chiaro
const OTHER = ['#7c4dff', '#0b8f82'];

export async function viewRide(app, { params: [id] }) {
  const p = (await api.myPending()).find(x => x.id === id);
  if (p) {
    const clean = renderRide(app, { ride: { ...p.ride, owner_id: me.id, profiles: { display_name: me.profile?.display_name } }, track: p.track, pending: true });
    // appena il caricamento finisce, ricarica la pagina con le opzioni di condivisione
    const t = setInterval(async () => {
      if (document.querySelector('.r3d, .sheet')) return;   // non sotto il replay 3D né con un pannello aperto
      if (!(await idb.allPending()).some(x => x.id === id)) { clearInterval(t); location.hash === '#/giro/' + id && window.dispatchEvent(new HashChangeEvent('hashchange')); }
      else api.uploadPending();
    }, 3000);
    return () => { clearInterval(t); clean && clean(); };
  }
  let offline = false;
  const got = await api.getRide(id).catch(e => { offline = api.noNet(e); return null; });
  if (!got) {
    app.innerHTML = `<div class="page">${topbar('Giro', '#/giri')}<p class="empty">${offline ? 'Manca la rete, e questo giro non è fra gli ultimi che hai aperto: riprova quando torna il segnale.' : 'Giro non trovato o non condiviso con te.'}</p></div>${nav('rides')}`;
    return;
  }
  return renderRide(app, got);
}
export async function viewShared(app, { params: [token] }) {
  let offline = false;
  const got = await api.getSharedRide(token).catch(e => { offline = api.noNet(e); return null; });
  if (!got) { app.innerHTML = `<div class="page">${topbar('Giro')}<p class="empty">${offline ? 'Manca la rete: riapri il link quando torna il segnale.' : 'Link non valido o non più condiviso.'}</p><a class="btn" href="#/">Apri Piega</a></div>`; return; }
  // il proprietario va alla pagina completa (con le opzioni di condivisione)
  if (me.id && got.ride.owner_id === me.id) { location.replace('#/giro/' + got.ride.id); return; }
  return renderRide(app, { ...got, shared: true });
}

const signed = g => `${g >= 0 ? '+' : '−'}${fmt1(Math.abs(g))} s`;
const cap = s => s.replace(/^./, m => m.toUpperCase());
const voteTxt = v => v >= 9.95 ? '10' : fmt1(v).replace(/,0$/, '');
function voteHtml(r) {
  if (!r) return '<p class="small muted" style="margin:0 0 8px">Curva troppo breve o con pochi dati: niente voto.</p>';
  return `<p class="cvote"><b>${voteTxt(r.score)}</b><span>${r.tip ? esc(cap(r.tip.text)) + '.' : 'Curva pulita: niente da correggere.'}</span></p>`;
}
// quanto fidarsi dei gradi: misurati, col margine tipico, e cosa lo allarga in questo giro
const TRUST = { good: 'Misura buona', mid: 'Misura discreta', low: 'Da prendere con cautela', none: 'Piega non misurata' };
function trustHtml(t, track) {
  const skip = track?.skip?.length;
  const txt = t.level === 'none' ? '' : `Gradi misurati dal giroscopio, margine tipico ±${t.err}°.`;
  return `<p class="small"><i class="${t.level}"></i><b>${TRUST[t.level]}.</b> <span class="muted">${txt}${t.why.length ? ' ' + esc(cap(t.why.join('; '))) + '.' : ''}${skip ? ` Hai tolto ${skip === 1 ? 'un tratto' : skip + ' tratti'} con la piega sbagliata.` : ''}</span></p>`;
}
// Per ogni campione del giro A, il campione del giro B nello stesso punto della strada (-1: B lì non c'è)
function pairUp(m, cum, n) {
  const at = new Int32Array(n).fill(-1);
  for (const st of m.stretches) { let j = st.iB0; for (let i = st.iA0; i <= st.iA1; i++) { while (j < st.iB1 && !(m.bOnA[j] >= cum[i])) j++; at[i] = j; } }
  return at;
}

function renderRide(app, { ride, track, pending, shared }) {
  const samples = decode(track), cum = cumulative(samples), t0 = Date.parse(ride.started_at);
  const holes = gaps(samples), holeMs = holes.reduce((a, g) => a + g.ms, 0);
  const own = !!me.id && ride.owner_id === me.id, mine = own && !pending, full = samples.length >= 2;
  const tabs = TABS.filter(([k]) => k !== 'confronto' || me.id);
  // la scheda aperta resta quella se la pagina si ridisegna (a caricamento finito succede)
  const [tabRide, tabWas] = (sessionStorage.getItem('piega_scheda') || '').split('|');
  let tab = tabRide === ride.id && tabs.some(t => t[0] === tabWas) ? tabWas : 'curve';
  // le curve si cercano dopo che la pagina è comparsa
  let cv = null, sc = null, dead = false, metric = 'speed', map = null, gg = null, r3 = null, rib = null, gain = null, detail = [], dOff = 0, dSel = -1, cursor = 0;
  let photos = [], roads = null, bikes = null;
  const cmps = [], done = new Set();
  const back = shared ? (me.id ? '#/' : null) : '#/giri';
  const stat = (v, u, l, id = '') => `<div class="stat"${id ? ` id="${id}"` : ''}><b class="cu">${v}${u ? `<small>${u}</small>` : ''}</b><span>${l}</span></div>`;

  app.innerHTML = `<div class="page">
    <div class="top">${back ? `<a class="btn icon ghost" href="${back}" aria-label="Indietro">${I.back}</a>` : ''}<h1 id="ttl">${esc(ride.title)}</h1>${mine ? `<button class="btn icon ghost" id="shareBtn" aria-label="Condividi">${I.share}</button>` : ''}${full || mine ? `<button class="btn icon ghost" id="moreBtn" aria-label="Altre azioni">${I.more}</button>` : ''}</div>
    <p class="muted small" style="margin-top:-4px">${[fmtDate(ride.started_at), ride.place, ride.profiles?.display_name, ride.groups?.name ? 'Gruppo ' + ride.groups.name : null].filter(Boolean).map(esc).join(' · ')}<span id="meteo">${ride.weather ? ' · ' + esc(weatherText(ride.weather)) : ''}</span>${pending ? ' · <b>sul telefono, non ancora caricato</b>' : ''}</p>
    ${ride.max_lean_left || ride.max_lean_right ? `<div class="rhead paper"><div class="two"><div class="l"><small>max sx</small><b>${fmt1(ride.max_lean_left)}°</b></div><div class="r"><small>max dx</small><b>${fmt1(ride.max_lean_right)}°</b></div></div>${leanStrip(ride.max_lean_left, ride.max_lean_right)}</div><div class="trust" id="trust"></div>` : ''}
    <div class="stats" style="margin:12px 0">
      ${stat(fmtKm(ride.distance_m), 'km', 'Distanza')}${stat(fmtDur(ride.moving_s || ride.duration_s), '', 'In movimento')}${stat(ride.curves != null ? fmtInt(ride.curves) : '–', '', 'Curve', 'stCv')}
      ${stat(ride.score != null ? voteTxt(ride.score) : '–', '', 'Voto di guida', 'stVote')}${stat(fmtInt(ride.max_speed), 'km/h', `Max, media ${fmtInt(ride.avg_speed)}`)}${stat(fmt2(ride.max_g_brake), 'G', 'Frenata max')}
    </div>
    <div id="ask"></div>
    ${!full ? '<p class="empty">Traccia non disponibile.</p>' : `
    <button class="btn primary go r3-open" id="r3Btn">Rivedi in 3D <i aria-hidden="true">${I.play}</i></button>
    <div class="rgrid"><div class="rcol1">
      <div class="seg" id="met" role="group" aria-label="Colore della traccia">${Object.entries(METRICS).map(([k, m]) => `<button data-m="${k}" class="${k === metric ? 'on' : ''}" aria-pressed="${k === metric}">${m.label}</button>`).join('')}</div>
      <div class="map" id="map" style="margin-top:8px"></div>
      <div id="rib"></div>
      <div class="readout" id="ro"></div>
      <div class="legend" id="cmpMapLeg"></div>
      ${holes.length ? `<p class="small muted gap-note"><b>Registrazione interrotta ${holes.length === 1 ? 'una volta' : holes.length + ' volte'}</b> (${holeMs < 90000 ? Math.round(holeMs / 1000) + ' s' : Math.round(holeMs / 60000) + ' min'} senza dati): app in secondo piano, schermo spento o GPS assente. Sulla mappa quel tratto è tratteggiato.</p>` : ''}
    </div><div class="rcol2">
      <div class="seg tabs" role="tablist" id="tabs">${tabs.map(([k, t]) => `<button role="tab" id="t-${k}" aria-controls="p-${k}" data-tab="${k}">${t}</button>`).join('')}</div>
      <div role="tabpanel" id="p-curve" aria-labelledby="t-curve" hidden><div id="cvD"><p class="small muted">Cerco le curve…</p></div><div id="curves"></div></div>
      <div role="tabpanel" id="p-guida" aria-labelledby="t-guida" hidden></div>
      <div role="tabpanel" id="p-strada" aria-labelledby="t-strada" hidden></div>
      <div role="tabpanel" id="p-confronto" aria-labelledby="t-confronto" hidden></div>
    </div></div>`}
    ${shared && !me.id ? '<p class="banner info" style="margin-top:16px">Ti piace? Registra anche tu i tuoi giri con Piega. <a href="#/accedi">Crea un account</a></p>' : ''}
  </div>${me.id ? nav('rides') : ''}`;

  if (mine) $('#shareBtn').onclick = () => shareSheet(ride);
  if ($('#moreBtn')) $('#moreBtn').onclick = () => moreSheet(ride, { own: mine, samples, track });
  countUp(app);
  if (!full) return;
  // mappa e curve subito dopo: la pagina compare senza aspettare i conti sulla traccia
  afterPaint(() => { if (!dead) build(); });

  // ------------------------------------------------------------------ mappa, striscia, punto scelto
  function build() {
    const pts = thin(samples, 3000);
    map = makeMap($('#map'));
    map.fitBounds(L.latLngBounds(pts.map(p => [p.la, p.lo])), { padding: [20, 20] });
    let tl = coloredTrack(map, pts, metric);
    map._cmp = L.layerGroup().addTo(map); map._shots = L.layerGroup().addTo(map);
    const last = samples[samples.length - 1];
    L.marker([samples[0].la, samples[0].lo], { icon: dotIcon('#6fe0a0'), title: 'Partenza', keyboard: false }).addTo(map);
    L.marker([last.la, last.lo], { icon: dotIcon('#ff6b6b'), title: 'Arrivo', keyboard: false }).addTo(map);
    map._cur = L.marker([samples[0].la, samples[0].lo], { icon: dotIcon('#111214'), zIndexOffset: 1000, interactive: false, keyboard: false }).addTo(map);
    const leg = legendControl(map), legend = () => {
      const m = METRICS[metric], f = v => metric === 'g' ? fmt2(v) : fmtInt(v);
      leg.set(`<b>${m.label}</b><i class="grad" style="background:${GRADIENT}"></i><span class="ends"><span>${f(tl.min)}</span><span>${f(tl.max)} ${m.unit}</span></span>${tl.blind ? '<span class="est">senza GPS: posizione stimata</span>' : ''}`);
    };
    legend();
    $$('#met button').forEach(b => b.onclick = () => {
      metric = b.dataset.m; $$('#met button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
      tl = coloredTrack(map, pts, metric, tl.layer); legend();
    });
    map.on('click', e => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < samples.length; i += 2) { const d = (samples[i].la - e.latlng.lat) ** 2 + (samples[i].lo - e.latlng.lng) ** 2; if (d < bd) { bd = d; best = i; } }
      setCursor(best);
    });
    rib = leanRibbon($('#rib'), samples, cum, { onCursor: setCursor });
    setCursor(0);
    $$('#tabs [data-tab]').forEach(b => b.onclick = () => openTab(b.dataset.tab));
    $('#tabs').onkeydown = e => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return;
      const k = tabs.findIndex(t => t[0] === tab), n = tabs[(k + d + tabs.length) % tabs.length][0]; openTab(n); $('#t-' + n).focus();
    };
    $('#r3Btn').onclick = e => replay(e.currentTarget);
    // il giro appena finito contro il fantasma (o già messo a confronto): si ricarica da solo
    const [who, ...ids] = (sessionStorage.getItem('piega_cmp') || '').split('|');
    afterPaint(async () => {
      if (dead) return;
      findCurves(); openTab(tab); loadPhotos();
      if (who === ride.id && me.id) for (const id of ids.filter(Boolean).slice(0, 2)) await compareWith({ id }).catch(() => {}); else if (who && who !== ride.id) sessionStorage.removeItem('piega_cmp');
      if (mine) complete();
    });
  }
  function setCursor(i) {
    cursor = i; const p = samples[i];
    map._cur.setLatLng([p.la, p.lo]);
    $('#ro').innerHTML = `<div><b>${fmtInt(p.s)}</b><span>km/h</span></div><div><b style="color:${p.l < 0 ? 'var(--left)' : 'var(--right)'}">${fmtInt(Math.abs(p.l))}° ${p.l < -1 ? 'sx' : p.l > 1 ? 'dx' : ''}</b><span>piega</span></div><div><b>${fmt2(Math.hypot(p.gx, p.gy))}</b><span>G</span></div><div><b>${fmtKm(cum[i])}</b><span>km · ${fmtDur(p.t / 1000)}</span></div>${cmps.filter(c => isFinite(c.m.gainA[i])).map(c => `<div><b style="color:${c.m.gainA[i] >= 0 ? 'var(--ok)' : 'var(--bad)'}">${signed(c.m.gainA[i])}</b><span style="color:${c.color}">distacco</span></div>`).join('')}`;
    rib?.setCursor(i); gain?.setCursor(i); detail.forEach(c => c.setCursor(i - dOff)); gg?.set(p);
  }
  const toMap = () => { if (!isWide()) $('#met').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const isWide = () => matchMedia('(min-width: 960px)').matches;
  // senza animazione: se si cambia pagina a metà zoom Leaflet va in errore
  const fly = (i0, i1, pad = 40) => map.fitBounds(L.latLngBounds(samples.slice(i0, i1 + 1).map(p => [p.la, p.lo])), { padding: [pad, pad], maxZoom: 17, animate: false });

  function openTab(k) {
    tab = k; sessionStorage.setItem('piega_scheda', ride.id + '|' + k);
    for (const [t] of tabs) { const on = t === k, b = $('#t-' + t); b.classList.toggle('on', on); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('#p-' + t).hidden = !on; }
    if (done.has(k)) return;
    done.add(k); ({ curve: drawCurves, guida: drawStyle, strada: drawRoad, confronto: drawCompare })[k]();
  }
  function findCurves() {
    cv = curves(samples); sc = rideScore(samples, cv);
    if ($('#trust')) $('#trust').innerHTML = trustHtml(leanTrust(samples, cv, track?.quality), track);
    if (ride.curves == null) $('#stCv b').textContent = fmtInt(cv.length);
    if (ride.score == null && sc.n >= 3) $('#stVote b').textContent = voteTxt(sc.avg);
    const top = d => { const c = cv.filter(x => x.dir === d).sort((a, b) => b.lean - a.lean)[0]; return c ? [{ i: c.apex, lean: c.lean, dir: d }] : []; };
    rib.setPeaks([...top(-1), ...top(1)]);
    let best = 0; cv.forEach((c, k) => { if (c.lean > cv[best].lean) best = k; }); dSel = cv.length ? best : -1;
  }

  // ------------------------------------------------------------------ Curve
  let cvSort = 'order', cvAll = false;
  const fmtS = v => fmt1(v).replace(/,0$/, '');
  // da quando si comincia a frenare (o dall'inizio) alla fine della curva
  const start = c => c.brake ? Math.min(c.brake.b0, c.i0) : c.i0;
  // dettaglio di una curva: velocità e piega/frenata da 3 s prima della frenata a 4 s dopo l'uscita
  function showCurve(k, { move = false } = {}) {
    const box = $('#cvD');
    if (!cv.length) { box.innerHTML = '<p class="muted">Nessuna curva con più di 12° di piega.</p>'; return; }
    dSel = (k + cv.length) % cv.length;
    const c = cv[dSel], b0 = start(c); let i0 = b0, i1 = c.i1;
    while (i0 > 0 && samples[i0].t > samples[b0].t - 3000) i0--;
    while (i1 < samples.length - 1 && samples[i1].t < samples[c.i1].t + 4000) i1++;
    const win = samples.slice(i0, i1 + 1), x = win.map(p => p.t - win[0].t), gas = reopenAfter(samples, c), br = curveBrakes(samples, c), parts = [];
    // sotto 0,35 G può essere solo gas chiuso (freno motore): non si può dire "freni"
    if (br.entry) parts.push(br.entry.g >= BRAKE_G
      ? `freni ${fmt2(br.entry.g)} G da ${fmtInt(br.entry.v)} km/h ${br.entry.inside ? 'e continui a frenare dentro la curva' : 'e rilasci prima di piegare'}`
      : `rallenti ${fmt2(br.entry.g)} G (gas chiuso o un filo di freno) da ${fmtInt(br.entry.v)} km/h ${br.entry.inside ? 'e continui anche dentro la curva' : 'e smetti prima di piegare'}`);
    else parts.push('entri senza rallentare');
    parts.push(`${fmtInt(c.lean)}° alla corda a ${fmtInt(c.vMin)} km/h`);
    if (br.mid) parts.push(br.mid.g >= BRAKE_G ? `poi freni di nuovo a metà curva (${fmt2(br.mid.g)} G)` : `poi rallenti di nuovo a metà curva (${fmt2(br.mid.g)} G, gas chiuso o freno)`);
    parts.push(gas == null ? 'non riapri il gas in uscita' : gas <= 0.3 ? 'riapri il gas già alla corda' : `riapri il gas ${fmtS(gas)} s dopo la corda`);
    parts.push(`esci a ${fmtInt(c.vOut)} km/h`);
    const side = c.dir < 0 ? '#1c66d0' : '#a85200', on = i => setCursor(i0 + i), xl = `${fmtS(x[x.length - 1] / 1000)} s`;
    // gli altri giri sulla stessa curva: si leggono nello stesso punto della strada, non allo stesso istante
    const oth = cmps.map(o => ({ o, r: onCurve(o, c) })).filter(q => q.r);
    const row = (name, col, lean, v, out, dt) => `<div role="row"><span role="cell"><i style="background:${col}"></i>${esc(name)}</span><b role="cell">${fmtInt(lean)}°</b><b role="cell">${fmtInt(v)}</b><b role="cell">${fmtInt(out)}</b><b role="cell"${dt == null ? '' : ` style="color:${dt > 0.05 ? 'var(--ok)' : dt < -0.05 ? 'var(--bad)' : 'inherit'}"`}>${dt == null ? '' : signed(dt)}</b></div>`;
    box.innerHTML = `<div class="cvhead"><button class="btn icon ghost" id="cvPrev" aria-label="Curva precedente">‹</button>
      <h3>Curva ${dSel + 1} di ${cv.length} · ${c.dir > 0 ? 'destra' : 'sinistra'} · ${fmtInt(c.lean)}°</h3>
      <button class="btn icon ghost" id="cvNext" aria-label="Curva successiva">›</button></div>
      <p class="small" id="cvTxt" style="margin:4px 0 8px">${esc(cap(parts.join(', ')))}.</p>
      ${voteHtml(sc.list[dSel])}
      ${oth.length ? `<div class="cmpc" role="table" aria-label="Questa curva nei giri a confronto"><div role="row"><span role="columnheader">Stessa curva</span><span role="columnheader">piega</span><span role="columnheader">minima</span><span role="columnheader">uscita</span><span role="columnheader">distacco</span></div>${row('Questo giro', '#111214', c.lean, c.vMin, c.vOut, null)}${oth.map(q => row(q.o.name, q.o.color, q.r.lean, q.r.vMin, q.r.vOut, q.r.gain)).join('')}</div>` : ''}
      <div class="chart" id="cvS"></div><div class="chart" id="cvL" style="margin-top:6px"></div>
      <div class="legend"><span><i style="background:#111214"></i>velocità</span><span><i style="background:${side}"></i>piega</span><span><i style="background:#9a9da5"></i>G ×100 (sotto: rallentamento)</span>${oth.map(q => `<span><i style="background:${q.o.color}"></i>${esc(q.o.name)}</span>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button class="btn sm" id="cvFilm">${I.play} Video di questa curva</button>${mine ? '<button class="btn sm ghost" id="cvBad">Piega sbagliata?</button>' : ''}</div>`;
    $('#cvFilm').onclick = e => replay(e.currentTarget, true);
    if ($('#cvBad')) $('#cvBad').onclick = async () => {
      if (!(await confirmBox(`Togliere questa curva (${fmtInt(c.lean)}°) dal conto? Serve se il telefono ha preso un colpo o il supporto si è girato. La piega di quel tratto non entra più nei massimi; il giro resta e puoi rimetterla da «Altre azioni».`, 'Toglila'))) return;
      try { await api.skipLean(ride.id, [samples[c.i0].t - 1000, samples[c.i1].t + 1000]); toast('Tolta: ho rifatto i massimi'); refresh(); } catch (er) { toast(api.errText(er)); }
    };
    detail.forEach(d => d.destroy()); dOff = i0;
    const band = [samples[c.i0].t - win[0].t, samples[c.i1].t - win[0].t], of = (o, f) => win.map((_, i) => { const j = o.at[i0 + i]; return j < 0 ? null : f(o.samples[j]); });
    detail = [
      lineChart($('#cvS'), { x, band, xLabel: xl, yLabel: 'km/h', onCursor: on, series: [...oth.map(q => ({ y: of(q.o, p => p.s), color: q.o.color, width: 1.4 })), { y: win.map(p => p.s), color: '#111214', width: 2 }] }),
      lineChart($('#cvL'), { x, band, xLabel: xl, yLabel: '° / G×100', symmetric: true, onCursor: on, series: [{ y: win.map(p => p.gy * 100), color: '#9a9da5', width: 1.3 }, ...oth.map(q => ({ y: of(q.o, p => Math.abs(p.l)), color: q.o.color, width: 1.4 })), { y: win.map(p => Math.abs(p.l)), color: side, width: 2 }] }),
    ];
    $('#cvPrev').onclick = () => showCurve(dSel - 1, { move: true });
    $('#cvNext').onclick = () => showCurve(dSel + 1, { move: true });
    $$('#curves [data-ci]').forEach(b => b.classList.toggle('on', +b.dataset.ci === dSel));
    if (move) { fly(b0, c.i1); setCursor(c.apex); }
  }
  // un altro giro sulla stessa curva: piega tenuta, minima, uscita, e quanto si guadagna dall'inizio della frenata
  function onCurve(o, c) {
    const a = start(c), j0 = o.at[a], j1 = o.at[c.i1]; if (j0 < 0 || j1 < 0 || j1 <= j0) return null;
    const S = o.samples, k0 = Math.max(j0, o.at[c.i0]); let v = Infinity; for (let j = k0; j <= j1; j++) v = Math.min(v, S[j].s);
    return { lean: Math.max(0, heldMax(S, p => p.l * c.dir, k0, j1).v), vMin: v, vOut: S[j1].s, gain: ((S[j1].t - S[j0].t) - (samples[c.i1].t - samples[a].t)) / 1000 };
  }
  function drawCurves() {
    if (dSel >= 0) showCurve(dSel); else return showCurve(0);
    listCurves();
  }
  function listCurves() {
    const box = $('#curves'), nR = cv.filter(c => c.dir > 0).length;
    const list = cv.map((c, k) => ({ c, k })).sort((a, b) => cvSort === 'lean' ? b.c.lean - a.c.lean : cvSort === 'brake' ? b.c.brakeG - a.c.brakeG : cvSort === 'vote' ? (sc.list[a.k]?.score ?? 99) - (sc.list[b.k]?.score ?? 99) : a.k - b.k);
    const shown = cvAll ? list : list.slice(0, 8);
    box.innerHTML = `<h3>Tutte le curve</h3><p class="small muted" style="margin-top:0">${cv.length} oltre i 12°: ${cv.length - nR} a sinistra, ${nR} a destra. Tocca una curva per vederla sulla mappa.</p>
      <div class="seg" id="cvSort" role="group" aria-label="Ordine">${[['order', 'In ordine'], ['lean', 'Più piegate'], ['brake', 'Frenate'], ['vote', 'Da rivedere']].map(([k, t]) => `<button data-s="${k}" class="${cvSort === k ? 'on' : ''}" aria-pressed="${cvSort === k}">${t}</button>`).join('')}</div>
      <div class="list" style="margin-top:8px">${shown.map(({ c, k }) => `<button class="item curve${k === dSel ? ' on' : ''}" data-ci="${k}">
        <span class="cnum ${c.dir > 0 ? 'r' : 'l'}">${k + 1}</span>
        <div class="grow"><div class="t">${c.dir > 0 ? 'Destra' : 'Sinistra'} · ${fmtInt(c.lean)}° <span class="small muted">km ${fmtKm(c.d)}</span></div>
        <div class="s">${fmtInt(c.vIn)} → ${fmtInt(c.vMin)} → ${fmtInt(c.vOut)} km/h${c.brake ? ` · ${c.brakeG >= BRAKE_G ? 'frenata' : 'rallenti'} ${fmt2(c.brakeG)} G da ${fmtInt(c.brake.v)} km/h${c.brake.trail ? ', anche dentro la curva' : `, ${fmtInt(c.brake.from)} m prima`}` : ''}</div></div>
        ${sc.list[k] ? `<div class="k"><b>${voteTxt(sc.list[k].score)}</b><span>voto</span></div>` : ''}</button>`).join('')}</div>
      ${list.length > 8 ? `<button class="btn block" id="cvMore" style="margin-top:8px">${cvAll ? 'Mostra meno' : `Mostra tutte (${list.length})`}</button>` : ''}`;
    box.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { cvSort = b.dataset.s; listCurves(); });
    if (box.querySelector('#cvMore')) box.querySelector('#cvMore').onclick = () => { cvAll = !cvAll; listCurves(); };
    box.querySelectorAll('[data-ci]').forEach(b => b.onclick = () => { showCurve(+b.dataset.ci, { move: true }); toMap(); });
  }

  // ------------------------------------------------------------------ Guida
  function drawStyle() {
    const box = $('#p-guida'), best = bestStretch(samples, cv), lt = leanTime(samples), body = bodyLean(samples);
    const sum = a => a.reduce((x, y) => x + y, 0), tot = sum(lt.left) + sum(lt.right), max = Math.max(...lt.left, ...lt.right, 1), rows = [0, 1, 2, 3, 4].filter(k => lt.left[k] + lt.right[k] >= 0.5);
    const sec = v => v < 0.5 ? '' : v < 90 ? `${Math.round(v)} s` : `${Math.round(v / 60)} min`;
    // il cerchio G per primo: in fondo, sotto a tutto il resto, non lo trovava nessuno
    box.innerHTML = `<h3 class="first">Cerchio G</h3><div class="gg" id="gg"></div>
      <div class="legend" style="justify-content:center"><span><i style="background:#ff2a3d"></i>G massima usata</span><span id="ggCmpLeg"></span></div>
      <p class="small muted" style="text-align:center;margin:4px 0 0"><span id="ggNote"></span> G laterale calcolata (velocità × imbardata), longitudinale misurata.</p>
      <h3>Voto di guida pulita</h3><div id="style">${sc.n >= 3 ? `<div class="vote-sum"><b>${fmt1(sc.avg)}</b><div><div class="small muted">Media di ${sc.n} curve${sc.left != null && sc.right != null ? `: <span style="color:var(--left)">sinistra ${fmt1(sc.left)}</span>, <span style="color:var(--right)">destra ${fmt1(sc.right)}</span>` : ''}. Conta quanto sei fluido: andare più forte o piegare di più non lo alza.</div></div></div>
        ${sc.focus ? `<p class="focus"><b>Da allenare: ${sc.focus.what}</b>, in ${sc.focus.n} curve su ${sc.n}. ${sc.focus.how}</p>` : '<p class="focus"><b>Nessun difetto che si ripete.</b></p>'}` : '<p class="muted">Troppo poche curve per un voto.</p>'}
      ${body != null ? `<p class="small muted body-note"><b class="${Math.abs(body) < 1.5 ? 'mid' : body > 0 ? 'in' : 'out'}">${body >= 0 ? '+' : '−'}${fmt1(Math.abs(body))}°</b> ${Math.abs(body) < 1.5 ? 'Nelle curve la moto ha piegato quanto richiesto dalla curva: corpo in linea con la moto.' : body > 0 ? 'Nelle curve la moto ha piegato meno di quanto richiesto dalla curva: il corpo stava dentro.' : 'Nelle curve la moto ha piegato più di quanto richiesto dalla curva: corpo fuori, o gomme larghe.'}</p>` : ''}
      ${best ? `<button class="item" id="best10"><div class="grow"><div class="t">I 10 km più guidati</div><div class="s">${best.curves} curve, dal km ${fmtInt(best.from / 1000)} al ${fmtInt((best.from + best.len) / 1000)}. Tocca per vederli sulla mappa.</div></div></button>` : ''}</div>
      ${mine && realRide(ride) ? '<div id="aiBox" style="margin:16px 0 0"></div>' : ''}
      ${rows.length && tot >= 20 ? `<h3>Tempo a ogni piega</h3><div class="ltime" role="table" aria-label="Tempo passato a ogni piega">${rows.map(k => `<div role="row"><span class="v" role="cell">${sec(lt.left[k])}</span><i class="l" style="--w:${lt.left[k] / max}"></i><b role="cell">${k === 4 ? '50°+' : `${(k + 1) * 10}-${(k + 2) * 10}°`}</b><i class="r" style="--w:${lt.right[k] / max}"></i><span class="v" role="cell">${sec(lt.right[k])}</span></div>`).join('')}</div>` : ''}
      <div id="tyre"></div>`;
    if (best) $('#best10').onclick = () => { setCursor(best.i0); fly(best.i0, best.i1, 30); toMap(); };
    gg = ggChart($('#gg'), samples); gg.set(samples[cursor]); refG();
    const il = gg.inLean;
    if (il) $('#ggNote').textContent = `In piega oltre 12° rallenti (gas chiuso o freno) il ${Math.round(il.brake * 100)}% del tempo, acceleri il ${Math.round(il.accel * 100)}%.`;
    if ($('#aiBox')) coachCard($('#aiBox'), {
      kind: 'ride', rideId: ride.id, title: 'Analisi AI del giro',
      intro: 'Un istruttore di guida sportiva virtuale legge i numeri di questo giro e delle sue curve: come freni ed entri, come pieghi ed esci, e cosa provare al prossimo giro per andare più forte e più pulito.',
      body: () => ({ tipo: 'ride', ride_id: ride.id, curve: rideCurveSummary(samples, cv) }),
    });
    if (own && ride.bike_id && (ride.max_lean_left || ride.max_lean_right)) garage().then(list => {
      const b = list.find(q => q.id === ride.bike_id), el = $('#tyre'); if (dead || !el || !b) return;
      el.innerHTML = '<h3>Bordo della gomma dietro</h3>' + (b.tyre_w ? `${tyreHtml(b.tyre_w, ride.max_lean_left, ride.max_lean_right)}<p class="small muted">Quanto ne resta mai toccato in questo giro, con la ${b.tyre_w} della ${esc(b.name)}. Stima grossolana, può sbagliare di un centimetro: conta solo la piega, non pressione, peso e profilo.</p>`
        : `<p class="small muted">Scrivi nel <a href="#/garage">garage</a> quanto è larga la gomma della ${esc(b.name)} e stimo quanto bordo ti resta.</p>`);
    });
  }
  const garage = () => bikes ? Promise.resolve(bikes) : api.garage().catch(() => []).then(l => (bikes = l));
  const refG = () => { if (!gg) return; gg.setRef(cmps[0]?.samples || null); if ($('#ggCmpLeg')) $('#ggCmpLeg').innerHTML = cmps[0] ? `<i style="background:${cmps[0].color}"></i>${esc(cmps[0].name)}` : ''; };

  // ------------------------------------------------------------------ Strada: foto, strade belle, meteo, rifarlo
  function drawRoad() {
    $('#p-strada').innerHTML = `<div id="shots"></div><h3>Strade belle di questo giro</h3><div id="roads"><p class="small muted">Cerco le strade…</p></div>
      ${!me.id ? '' : '<h3>Rifarlo</h3>' + (isComputer() ? '<p class="small muted">Dal telefono, apri questo giro e tocca «Seguilo sul cruscotto»: la strada compare davanti a te mentre guidi.</p>' : '<p class="small muted" style="margin-top:0">Sul cruscotto vedi la strada da seguire e quanto manca. Niente indicazioni di svolta.</p><button class="btn block" id="again">Seguilo sul cruscotto</button>')}
      <p class="small muted" id="wxNote" style="margin-top:16px"></p>`;
    if ($('#again')) $('#again').onclick = () => follow({ name: ride.title, kind: 'ride', id: ride.id, line: rideLine(samples) });
    drawShots(); drawWeather(); findRoads().then(drawRoads).catch(() => { if (!dead) $('#roads').innerHTML = '<p class="small muted">Elenco delle strade non disponibile senza rete.</p>'; });
  }
  function drawWeather() {
    if (dead) return; const w = ride.weather;
    if ($('#meteo') && w) $('#meteo').textContent = ' · ' + weatherText(w);
    if ($('#wxNote') && w) $('#wxNote').innerHTML = `A metà giro ${esc(weatherText(w))}${w.p ? `, pioggia ${fmt1(w.p)} mm nell'ora` : ''}. Dati ${WEATHER_CREDIT}.`;
  }
  // le strade del catalogo percorse in questo giro (il conto si fa una volta per pagina)
  let roadsQ = null;
  const findRoads = () => roadsQ ||= loadRoads().then(({ list }) => roadsOf(samples, list)).then(r => (roads = r)).catch(e => { roadsQ = null; throw e; });
  async function drawRoads() {
    const box = $('#roads'); if (dead || !box) return;
    if (!roads.length) { box.innerHTML = `<p class="small muted" style="margin-top:0">Nessuna strada del <a href="#/esplora">catalogo</a> percorsa per intero in questo giro.</p>`; return; }
    const info = me.id ? await api.roadsInfo(roads.map(f => f.r.id)).catch(() => []) : []; if (dead) return;
    box.innerHTML = roads.map((f, k) => `<div class="rdone">${roadItem(f.r)}<p class="small" style="margin:6px 0 0">In questo giro <b>${f.curves} curve</b>, piega tipica <b>${fmtInt(f.lean)}°</b>, massima ${fmtInt(f.lean_max)}°${f.score != null ? `, voto ${fmt1(f.score)}` : ''}. <button class="lnk" data-see="${k}">Vedila sulla mappa</button></p>${own ? `<div data-rev="${k}"></div>` : ''}</div>`).join('');
    fillShapes(box, roads.map(f => f.r));
    box.querySelectorAll('[data-see]').forEach(b => b.onclick = () => { const f = roads[+b.dataset.see]; setCursor(f.i0); map.fitBounds(L.latLngBounds(f.r.line), { padding: [30, 30], maxZoom: 16, animate: false }); toMap(); });
    box.querySelectorAll('[data-rev]').forEach(el => { const f = roads[+el.dataset.rev]; reviewBox(el, f.r, info.find(i => i.road_id === f.r.id) || {}, { quiet: true }); });
  }
  // giro nuovo con una strada bella: una domanda sola, qui in alto, e poi basta
  async function askRoad() {
    if (!roads?.length || Date.now() - t0 > 4 * 864e5) return;
    const said = JSON.parse(localStorage.getItem('piega_chiesto') || '[]'); if (said.includes(ride.id)) return;
    const info = await api.roadsInfo(roads.map(f => f.r.id)).catch(() => null); if (dead || !info) return;
    const f = roads.find(q => { const x = info.find(i => i.road_id === q.r.id); return !(x?.my_asphalt || x?.my_traffic); }), el = $('#ask'); if (!f || !el) return;
    const close = () => { localStorage.setItem('piega_chiesto', JSON.stringify([ride.id, ...said].slice(0, 30))); el.innerHTML = ''; };
    el.innerHTML = `<div class="askbox"><button class="btn icon ghost" id="askX" aria-label="Chiudi">${I.close}</button><p>Hai fatto <b>${esc(roadName(f.r))}</b>. Com'era?</p><div id="askQ"></div></div>`;
    $('#askX').onclick = close;
    reviewBox($('#askQ'), f.r, {}, { quiet: true, onAll: () => setTimeout(() => { if (!dead) { close(); toast('Grazie: lo vede chi cerca strade lì.'); } }, 500) });
  }
  // ciò che manca nella riga di un proprio giro: riassunto, meteo, strade belle. In silenzio, una volta sola.
  async function complete() {
    if (!navigator.onLine) return;
    try {
      if (!ride.sketch) Object.assign(ride, await api.fillSummary(ride.id, samples));
      if (!ride.weather) { const w = await fetchWeather(ride).catch(() => null); if (w) { ride.weather = w; drawWeather(); await api.updateRide(ride.id, { weather: w }); } }
      if (ride.roads_v !== CATALOG_V) { await findRoads(); await api.saveRoadRides(ride.id, roads, CATALOG_V); ride.roads_v = CATALOG_V; }
      else if (Date.now() - t0 < 4 * 864e5) await findRoads();
      if (!dead) askRoad();
    } catch (e) { console.warn('completamento', e); }
  }

  // ------------------------------------------------------------------ foto
  async function loadPhotos() {
    if (pending) return;
    try { photos = shared ? await api.signPhotos(ride.photos) : await api.ridePhotos(ride.id); } catch { photos = []; }
    if (dead) return; drawShots(); pins();
  }
  function pins() {
    map._shots.clearLayers();
    photos.forEach((p, k) => { if (p.lat != null) L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', iconSize: [40, 40], iconAnchor: [20, 46], html: `<div class="shotpin"><img src="${esc(p.url)}" alt=""></div>` }), title: `Foto ${k + 1}`, zIndexOffset: 500 }).on('click', () => viewer(k)).addTo(map._shots); });
  }
  function drawShots() {
    const el = $('#shots'); if (!el) return;
    if (!photos.length && !mine) { el.innerHTML = ''; return; }
    const room = mine && photos.length < PHOTO_MAX;
    el.innerHTML = `${photos.length ? `<div class="shots">${photos.map((p, k) => `<button data-k="${k}" aria-label="Foto ${k + 1}${p.t_ms != null ? ', dopo ' + fmtDur(p.t_ms / 1000) : ''}"><img src="${esc(p.url)}" alt="" loading="lazy"></button>`).join('')}</div>` : '<p class="small muted" style="margin-bottom:8px">Le foto finiscono sulla mappa nel punto in cui le hai scattate. Le vede solo chi può vedere il giro.</p>'}
      ${room ? `<label class="btn block" id="addShot">${I.plus} <span>${photos.length ? 'Aggiungi altre foto' : 'Aggiungi foto'}</span><input type="file" accept="image/*" multiple hidden></label>` : mine ? `<p class="small muted">Dodici foto: è il massimo per un giro.</p>` : ''}`;
    el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => viewer(+b.dataset.k));
    const inp = el.querySelector('#addShot input'); if (inp) inp.onchange = () => addShots([...inp.files]);
  }
  async function addShots(files) {
    const btn = $('#addShot'), list = files.slice(0, PHOTO_MAX - photos.length); let ok = 0, lost = 0, bad = 0, err = '';
    btn.classList.add('busy');
    for (const [n, f] of list.entries()) {
      btn.querySelector('span').textContent = `Carico ${n + 1} di ${list.length}…`;
      try { const info = await shotInfo(f), small = await shrink(f); let i = placeShot(info, samples, t0); if (i == null) { i = cursor; lost++; } const p = samples[i]; await api.addPhoto(ride.id, small, { t: Math.round(p.t), la: p.la, lo: p.lo }); ok++; } catch (e) { err = api.errText(e); bad++; }
    }
    await loadPhotos();
    // ciò che manca si dice per primo: chi crede di averle tutte qui potrebbe cancellarle dal telefono
    const over = files.length - list.length, some = ok === 1 ? 'Foto aggiunta' : `${ok} foto aggiunte`, miss = [];
    if (bad) miss.push(bad === 1 ? 'una non si è caricata: riprova con quella' : `${bad} non si sono caricate: riprova con quelle`);
    if (over) miss.push(`${over === 1 ? 'una lasciata' : over + ' lasciate'} fuori, perché un giro ne tiene ${PHOTO_MAX}`);
    if (ok && miss.length) return toast(`${some}, ${miss.join('; ')}.`, 7000);
    // chi non porta scritta né l'ora né il posto va nel punto scelto: si può spostare dal pannello della foto
    toast(err && !ok ? err : lost ? `${lost === 1 ? 'Una foto non porta scritto dove è stata scattata: l\'ho messa' : lost + ' foto non portano scritto dove sono state scattate: le ho messe'} nel punto scelto sulla mappa.` : some, lost ? 5500 : 2800);
  }
  function viewer(k) {
    sheet('<div id="vw"></div>', (el, close) => {
      const draw = () => {
        const p = photos[k], i = p.t_ms == null ? null : samples.findIndex(q => q.t >= p.t_ms);
        el.innerHTML = `<div class="viewer"><img src="${esc(p.url)}" alt="Foto ${k + 1} del giro" width="${p.w || 4}" height="${p.h || 3}"></div>
          <div class="cvhead">${photos.length > 1 ? '<button class="btn icon ghost" data-go="-1" aria-label="Foto precedente">‹</button>' : ''}<h3>Foto ${k + 1} di ${photos.length}${i > 0 ? ` · km ${fmtKm(cum[i])}` : ''}</h3>${photos.length > 1 ? '<button class="btn icon ghost" data-go="1" aria-label="Foto successiva">›</button>' : ''}</div>
          <div class="stack" style="margin-top:12px">${mine ? `<button class="btn" id="phHere">${I.pin} Spostala nel punto scelto sulla mappa</button><button class="btn danger" id="phDel">${I.trash} Elimina la foto</button>` : ''}<button class="btn" data-close>Chiudi</button></div>`;
        el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { k = (k + +b.dataset.go + photos.length) % photos.length; draw(); });
        const run = async (fn, msg) => { close(); try { await fn(); await loadPhotos(); toast(msg); } catch (e) { toast(api.errText(e)); } };
        if (el.querySelector('#phHere')) el.querySelector('#phHere').onclick = () => { const q = samples[cursor]; run(() => api.movePhoto(p, { t: Math.round(q.t), la: q.la, lo: q.lo }), 'Spostata'); };
        if (el.querySelector('#phDel')) el.querySelector('#phDel').onclick = async () => { close(); if (await confirmBox('Eliminare la foto? Non si può recuperare.', 'Elimina', true)) run(() => api.deletePhoto(p), 'Foto eliminata'); };
      };
      draw();
    });
  }

  // ------------------------------------------------------------------ Confronto sullo stesso tratto, con uno o due giri
  const remember = () => sessionStorage.setItem('piega_cmp', [ride.id, ...cmps.map(c => c.ride.id)].join('|'));
  // come si chiama l'altro giro: chi guidava, se è di un altro; il titolo se è mio (la data, se si chiamano uguali)
  const rival = r => (r.owner_id !== ride.owner_id && r.profiles?.display_name ? `${r.profiles.display_name}, ${fmtDate(r.started_at, false).toLowerCase()}` : r.title === ride.title ? fmtDate(r.started_at, false) : r.title);
  async function choose() {
    pickCompare(ride, cmps.map(c => c.ride.id), async other => { if (!other) return; const b = $('#cmpBtn'); if (b) { b.disabled = true; b.textContent = 'Cerco i tratti in comune…'; } await compareWith(other); if (!dead) drawCompare(); });
  }
  async function compareWith(other) {
    const t = other.track ? other : await api.getRide(other.id).catch(() => null), s2 = decode(t?.track);
    if (dead) return;
    if (s2.length < 2) return toast('Traccia non disponibile: riprova quando hai rete.');
    // il confronto è il conto più lungo della pagina: prima si lascia chiudere il pannello
    await new Promise(r => afterPaint(r));
    if (dead || cmps.length >= 2 || cmps.some(c => c.ride.id === t.ride.id)) return;
    const m = matchTracks(samples, s2);
    const color = OTHER.find(c => !cmps.some(x => x.color === c));
    cmps.push({ samples: s2, ride: t.ride, m, at: pairUp(m, cum, samples.length), color, name: rival(t.ride) });
    remember(); changedCompare();
    if (!m.stretches.length) toast('Nessun tratto in comune con quel giro.');
  }
  function changedCompare() {
    map._cmp.clearLayers();
    cmps.forEach((c, k) => {
      L.polyline(thin(c.samples, 2000).map(p => [p.la, p.lo]), { color: c.color, weight: 3, opacity: 0.6, dashArray: k ? '2 7' : '7 6', interactive: false }).addTo(map._cmp);
      // tratti in comune col primo: alone verde dove questo giro guadagna tempo, rosso dove ne perde
      if (!k) for (const st of c.m.stretches) for (const pc of st.pieces) L.polyline(pc.pts, { color: pc.gain > 0.3 ? '#6fe0a0' : pc.gain < -0.3 ? '#ff6b6b' : '#8a8a92', weight: 12, opacity: 0.45, interactive: false }).addTo(map._cmp).bringToBack();
    });
    $('#cmpMapLeg').innerHTML = cmps.map(c => `<span><i style="background:${c.color}"></i>${esc(c.name)}</span>`).join('') + (cmps[0]?.m.stretches.length ? '<span><i style="background:#6fe0a0"></i>qui guadagni</span><span><i style="background:#ff6b6b"></i>qui perdi</span>' : '');
    refG(); if (done.has('confronto')) drawCompare(); if (done.has('curve') && cv.length) showCurve(dSel); setCursor(cursor);
  }
  function drawCompare() {
    const box = $('#p-confronto'), on = cmps.filter(c => c.m.stretches.length); gain?.destroy(); gain = null;
    if (!cmps.length) {
      box.innerHTML = `<p>Metti accanto a questo un altro giro sulla stessa strada, tuo o di un amico: vedi curva per curva dove guadagni e dove perdi. Puoi metterne due.</p><button class="btn primary block" id="cmpBtn">Scegli un giro</button><div id="cmpBox"></div>`;
      $('#cmpBtn').onclick = choose; return;
    }
    // le curve dove si perde e si guadagna di più, rispetto al primo giro
    const worst = on.length ? cv.map((c, k) => ({ k, c, r: onCurve(on[0], c) })).filter(q => q.r).sort((a, b) => a.r.gain - b.r.gain) : [], pick = [...worst.slice(0, 3).filter(q => q.r.gain < -0.15), ...worst.slice(-3).reverse().filter(q => q.r.gain > 0.15)];
    box.innerHTML = `<div class="list" id="cmpWho">${cmps.map((c, k) => `<div class="item"><i class="sq" style="background:${c.color}"></i><div class="grow"><div class="t">${esc(c.ride.title)}</div><div class="s">${esc([c.ride.profiles?.display_name, fmtDate(c.ride.started_at, false)].filter(Boolean).join(' · '))}</div></div><button class="btn sm ghost" data-off="${k}">Togli</button></div>`).join('')}</div>
      <div class="row" style="margin:12px 0">${cmps.length < 2 ? '<button class="btn grow" id="cmpBtn">Aggiungi un altro giro</button>' : ''}${on.length ? `<button class="btn grow" id="cmp3d">${I.play} Affiancati in 3D</button>` : ''}</div>
      ${on.length ? `<div id="cmpD"><h3>Distacco lungo la strada</h3><p class="small muted" style="margin:0 0 6px">In secondi. Sopra lo zero sei davanti tu.</p><div class="chart" id="cD"></div></div>` : ''}
      ${pick.length ? `<h3>Dove cambia di più</h3><p class="small muted" style="margin-top:0">Rispetto a ${esc(on[0].name)}, dalla frenata all'uscita.</p><div class="list">${pick.map(q => `<button class="item curve" data-cv="${q.k}"><span class="cnum ${q.c.dir > 0 ? 'r' : 'l'}">${q.k + 1}</span><div class="grow"><div class="t">${q.c.dir > 0 ? 'Destra' : 'Sinistra'} · km ${fmtKm(q.c.d)}</div><div class="s">tu ${fmtInt(q.c.lean)}° e ${fmtInt(q.c.vMin)} km/h, lì ${fmtInt(q.r.lean)}° e ${fmtInt(q.r.vMin)} km/h</div></div><div class="k"><b style="color:${q.r.gain > 0 ? 'var(--ok)' : 'var(--bad)'}">${signed(q.r.gain)}</b></div></button>`).join('')}</div>` : ''}
      <div id="cmpBox">${cmps.map((c, n) => !c.m.stretches.length ? `<p class="banner" style="margin-top:10px">${esc(c.name)}: nessun tratto in comune. I due giri non passano dalle stesse strade nello stesso verso.</p>`
        : `<h3>${c.m.stretches.length === 1 ? 'Tratto in comune' : 'Tratti in comune'} con ${esc(c.name)}</h3><div class="list">${c.m.stretches.map((st, k) => `<button class="item" data-st="${n}:${k}"><div class="grow"><div class="t">${c.m.stretches.length > 1 ? `Tratto ${k + 1} · ` : ''}${fmtKm(st.len)} km</div>
          <div class="s" style="white-space:normal">tu ${fmtDur(st.tA)}, ${fmtInt(st.vA)} km/h di media, piega ${fmtInt(st.leanA)}° · lì ${fmtDur(st.tB)}, ${fmtInt(st.vB)} km/h, ${fmtInt(st.leanB)}°</div></div>
          <div class="k"><b style="color:${st.gain > 0.5 ? 'var(--ok)' : st.gain < -0.5 ? 'var(--bad)' : 'inherit'}">${signed(st.gain)}</b> <span>${st.gain >= 0 ? 'vantaggio' : 'ritardo'}</span></div></button>`).join('')}</div>`).join('')}</div>`;
    if ($('#cmpBtn')) $('#cmpBtn').onclick = choose;
    if ($('#cmp3d')) $('#cmp3d').onclick = e => replay(e.currentTarget);
    box.querySelectorAll('[data-off]').forEach(b => b.onclick = () => { cmps.splice(+b.dataset.off, 1); remember(); changedCompare(); });
    box.querySelectorAll('[data-cv]').forEach(b => b.onclick = () => { openTab('curve'); showCurve(+b.dataset.cv, { move: true }); toMap(); });
    box.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { const [n, k] = b.dataset.st.split(':'), st = cmps[n].m.stretches[k]; setCursor(st.iA0); fly(st.iA0, st.iA1, 30); toMap(); });
    if (on.length) { gain = lineChart($('#cD'), { x: cum, yLabel: 's', symmetric: true, onCursor: setCursor, series: on.map(c => ({ y: Array.from(c.m.gainA), color: c.color, width: 2 })) }); gain.setCursor(cursor); }
  }

  // ------------------------------------------------------------------ replay 3D (si scarica solo quando serve)
  async function replay(b, film = false) {
    b.disabled = true;
    try {
      const { openReplay } = await import('../replay3d.js');
      if (dead) return;
      if (!cv) findCurves();
      r3 = openReplay({
        samples, title: ride.title, at: cv[dSel] ? cv[dSel].apex : 0, film, look: ride.bike_look, started: ride.started_at,
        compare: cmps.filter(c => c.m.stretches.length).map(c => ({ samples: c.samples, title: c.name, look: c.ride.bike_look })),
        pick: me.id ? () => new Promise(res => pickCompare(ride, cmps.map(c => c.ride.id), async other => {
          if (!other) return res(null);
          const t = await api.getRide(other.id).catch(() => null), s2 = decode(t?.track);
          if (s2.length < 2) { toast('Traccia non disponibile: riprova quando hai rete.'); return res(null); }
          res({ samples: s2, title: rival(t.ride), look: t.ride.bike_look });
        }).catch(() => { toast('Elenco non disponibile: riprova quando hai rete.'); res(null); })) : null,
      });
    } catch (e) { console.warn('replay', e); toast('Il replay 3D non si è caricato: riprova quando hai rete.'); }
    b.disabled = false;
  }
  return () => { dead = true; r3?.destroy(); gain?.destroy(); detail.forEach(c => c.destroy()); gg?.destroy(); rib?.destroy(); map?.remove(); };
}
