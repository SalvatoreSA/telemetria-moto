// La pagina di un giro. In alto i massimi, poi la mappa con la piega di tutto il giro, sempre in vista; sotto,
// quattro schede: Curve (una per una), Guida (cerchio G, coach, voto, tempo in piega, gomma), Strada (foto, strade
// belle, meteo), Confronto (fino a due altri giri). Vale per i propri giri, per quelli condivisi e per chi
// apre un link senza account. Le schede si disegnano alla prima apertura.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, sheet, fmtKm, fmtDur, fmtDate, fmtInt, fmt1, fmt2, curvesText, I, countUp, afterPaint, leanStrip, bodyStrip, isComputer, confirmBox, reducedMotion, emptyBox, waitBox, fmtDay } from '../ui.js';
import { nav, topbar, refresh, redrawSoon, remember, recall } from '../app.js';
import { decode, cumulative, thin, gaps, curves, matchTracks, reopenAfter, curveBrakes, bestStretch, leanTime, heldMax } from '../track.js';
import { rideScore, leanTrust } from '../score.js';
import { rideBody, bodyWord, bodyHelp } from '../body.js';
import { makeMap, coloredTrack, METRICS, dotIcon, endIcon, GRADIENT } from '../map.js';
import { lineChart, ggChart, leanRibbon } from '../charts.js';
import { ink } from '../theme.js';
import { idb } from '../idb.js';
import { rideCoachBox } from './coach.js';
import { loadRoads, roadsOf, roadName, CATALOG_V } from '../roads.js';
import { rideLine } from '../route.js';
import { fetchWeather, weatherText, WEATHER_CREDIT } from '../weather.js';
import { tyreHtml } from '../tyre.js';
import { shotInfo, placeShot, shrink, PHOTO_MAX } from '../photos.js';
import { roadItem, fillShapes, follow, reviewBox } from './explore.js';
import { pickCompare, shareSheet, moreSheet } from './ride-sheets.js';
import { $t } from '../i18n.js';

// Il telefono misura solo quanto si rallenta: chiudendo il gas il freno motore dà già 0,1-0,25 G.
// Da 0,35 G in su è quasi sicuramente freno (non si sa se anteriore o posteriore).
const BRAKE_G = 0.35;
const TABS = [['curve', $t('Curve')], ['guida', $t('Guida')], ['strada', $t('Strada')], ['confronto', $t('Confronto')]];
// colori dei giri affiancati: gli stessi del replay 3D, più scuri perché qui il foglio è chiaro
const OTHER = ['ghost', 'other'];           // i colori dei giri a confronto (css/app.css)

export async function viewRide(app, { params: [id] }) {
  const p = (await api.myPending()).find(x => x.id === id);
  if (p) {
    const clean = renderRide(app, { ride: { ...p.ride, owner_id: me.id, profiles: { display_name: me.profile?.display_name } }, track: p.track, pending: true });
    // finito il caricamento la pagina si ridisegna da sé, con le opzioni di condivisione; se in quel momento era in uso si riprova qui
    const t = setInterval(async () => { if ((await idb.allPending()).some(x => x.id === id)) api.uploadPending(); else redrawSoon(); }, 3000);
    return () => { clearInterval(t); clean && clean(); };
  }
  let offline = false;
  const got = await api.getRide(id).catch(e => { offline = api.noNet(e); return null; });
  if (!got) {
    app.innerHTML = `<div class="page">${topbar($t('Giro'), '#/giri')}${emptyBox(offline ? $t('Manca la rete, e questo giro non è fra gli ultimi che hai aperto: riprova quando torna il segnale.') : $t('Giro non trovato o non condiviso con te.'), `<a class="btn" href="#/giri">${$t('I tuoi giri')}</a>`)}</div>${nav('rides')}`;
    return;
  }
  return renderRide(app, got);
}
export async function viewShared(app, { params: [token] }) {
  let offline = false;
  const got = await api.getSharedRide(token).catch(e => { offline = api.noNet(e); return null; });
  if (!got) { app.innerHTML = `<div class="page">${topbar($t('Giro'))}${emptyBox(offline ? $t('Manca la rete: riapri il link quando torna il segnale.') : $t('Link non valido o non più condiviso.'), `<a class="btn" href="#/">${$t('Apri Piega')}</a>`)}</div>`; return; }
  // il proprietario va alla pagina completa (con le opzioni di condivisione)
  if (me.id && got.ride.owner_id === me.id) return go('#/giro/' + got.ride.id, { replace: true });
  return renderRide(app, { ...got, shared: true });
}

const signed = g => `${g >= 0 ? '+' : '−'}${fmt1(Math.abs(g))} s`;
const cap = s => s.replace(/^./, m => m.toUpperCase());
const voteTxt = v => v >= 9.95 ? '10' : fmt1(v);
function voteHtml(r) {
  if (!r) return `<p class="cvote muted">${$t('Curva troppo breve o con pochi dati: niente voto.')}</p>`;
  return `<p class="cvote"><b>${voteTxt(r.score)}</b><span>${r.tip ? esc(cap(r.tip.text)) + '.' : $t('Curva pulita: niente da correggere.')}</span></p>`;
}
// quanto fidarsi dei gradi: misurati, col margine tipico, e cosa lo allarga in questo giro
const TRUST = { good: $t('Misura buona'), mid: $t('Misura discreta'), low: $t('Da prendere con cautela'), none: $t('Piega non misurata') };
function trustHtml(t, track) {
  const skip = track?.skip?.length;
  const txt = t.level === 'none' ? '' : $t`Dal giroscopio, margine tipico ±${t.err}°.`;
  return `<p><i class="${t.level}"></i><b>${TRUST[t.level]}.</b> <span>${txt}${t.why.length ? ' ' + esc(cap(t.why.join('; '))) + '.' : ''}${skip ? ` ${$t`Hai tolto ${skip === 1 ? $t('un tratto') : skip + $t(' tratti')} con la piega sbagliata.`}` : ''}</span></p>`;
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
  // la scheda da aprire: quella chiesta da un'altra pagina (id|scheda, vale una volta), o quella di prima se si torna o si ridisegna
  const [askRide, askTab] = (sessionStorage.getItem('piega_scheda') || '').split('|'); sessionStorage.removeItem('piega_scheda');
  let tab = [askRide === ride.id && askTab, recall('tab')].find(k => tabs.some(t => t[0] === k)) || 'curve';
  // le curve si cercano dopo che la pagina è comparsa
  let cv = null, sc = null, bd = null, cmpBack = null, dead = false, metric = 'speed', map = null, gg = null, r3 = null, rib = null, gain = null, detail = [], dOff = 0, dSel = -1, cursor = 0;
  let photos = [], roads = null, bikes = null;
  const cmps = [], done = new Set();
  const back = shared ? (me.id ? '#/' : null) : '#/giri';
  const stat = (v, u, l, id = '') => `<div class="stat"${id ? ` id="${id}"` : ''}><b class="cu">${v}${u ? `<small>${u}</small>` : ''}</b><span>${l}</span></div>`;

  app.innerHTML = `<div class="page">
    ${topbar(ride.title, back, { id: 'ttl', detail: true, acts: (mine ? `<button class="btn icon ghost" id="shareBtn" aria-label="${$t('Condividi')}">${I.share}</button>` : '') + (full || mine ? `<button class="btn icon ghost" id="moreBtn" aria-label="${$t('Altre azioni')}">${I.more}</button>` : '') })}
    <p class="sub">${[fmtDate(ride.started_at), ride.place, own ? null : ride.profiles?.display_name, ride.groups?.name ? $t`Gruppo ${ride.groups.name}` : null].filter(Boolean).map(esc).join(' · ')}<span id="meteo">${ride.weather ? ' · ' + esc(weatherText(ride.weather)) : ''}</span>${pending ? ` · <b>${$t('sul telefono, non ancora caricato')}</b>` : ''}</p>
    <div class="${full ? 'ride-g' : ''}"><div class="rtop">${ride.max_lean_left || ride.max_lean_right ? `<div class="rhead paper"><div class="two"><div class="l"><small>${$t('max sx')}</small><b>${fmt1(ride.max_lean_left)}°</b></div><div class="r"><small>${$t('max dx')}</small><b>${fmt1(ride.max_lean_right)}°</b></div></div>${leanStrip(ride.max_lean_left, ride.max_lean_right)}<div class="trust" id="trust"></div></div>` : ''}
    <div class="stats tight">
      ${stat(fmtKm(ride.distance_m), 'km', $t('Distanza'))}${stat(fmtDur(ride.moving_s || ride.duration_s), '', $t('In movimento'))}${stat(ride.curves != null ? fmtInt(ride.curves) : '–', '', $t('Curve'), 'stCv')}
      ${stat(ride.score != null ? voteTxt(ride.score) : '–', '', $t('Voto di guida'), 'stVote')}${stat(fmtInt(ride.max_speed), 'km/h', $t`Max, media ${fmtInt(ride.avg_speed)}`)}${stat(fmt2(ride.max_g_brake), 'G', $t('Frenata max'))}
    </div></div>
    ${!full ? emptyBox($t('La traccia di questo giro non è disponibile: restano i numeri.')) : `
    <div class="rcol1">
      <div class="mbar"><div class="chips" id="met" role="group" aria-label="${$t('Colore della traccia')}">${Object.entries(METRICS).map(([k, m]) => `<button class="chip${k === metric ? ' on' : ''}" data-m="${k}" aria-pressed="${k === metric}">${m.label}</button>`).join('')}</div><div class="scale" id="leg"></div></div>
      <div class="stick"><div class="mapbox"><div class="map" id="map"></div><button class="btn primary sm" id="r3Btn">${I.play} ${$t('Rivedi in 3D')}</button></div>
        <div class="readout" id="ro"></div><div class="rogap" id="gapRo"></div><div id="rib"></div></div>
      <div class="legend" id="cmpMapLeg"></div>
      ${holes.length ? `<p class="small muted gap-note">${$t`<b>Registrazione interrotta ${holes.length === 1 ? $t('una volta') : holes.length + $t(' volte')}</b> (${holeMs < 90000 ? Math.round(holeMs / 1000) + ' s' : Math.round(holeMs / 60000) + ' min'} senza dati): app in secondo piano, schermo spento o GPS assente. Sulla mappa quel tratto è tratteggiato.`}</p>` : ''}
    </div>
    <div class="rcol2"><div id="ask"></div><i id="tabsAt"></i>
      <div class="seg tabs" role="tablist" id="tabs" aria-label="${$t('Il giro nel dettaglio')}">${tabs.map(([k, t]) => `<button role="tab" id="t-${k}" aria-controls="p-${k}" data-tab="${k}">${t}</button>`).join('')}</div>
      <div role="tabpanel" id="p-curve" aria-labelledby="t-curve" hidden><div id="cvD">${waitBox($t('Cerco le curve…'))}</div><div id="curves"></div></div>
      <div role="tabpanel" id="p-guida" aria-labelledby="t-guida" hidden></div>
      <div role="tabpanel" id="p-strada" aria-labelledby="t-strada" hidden></div>
      <div role="tabpanel" id="p-confronto" aria-labelledby="t-confronto" hidden></div>
    </div>`}</div>
    ${shared && !me.id ? `<p class="banner info">${$t('Piega misura la piega dal telefono sul manubrio, curva per curva. <a href="#/accedi">Crea un account</a>')}</p>` : ''}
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
    map.fitBounds(L.latLngBounds(pts.map(p => [p.la, p.lo])), { paddingTopLeft: [20, 18], paddingBottomRight: [20, 48] });      // sotto c'è «Rivedi in 3D»
    let tl = coloredTrack(map, pts, metric);
    map._cmp = L.layerGroup().addTo(map); map._shots = L.layerGroup().addTo(map);
    const last = samples[samples.length - 1];
    L.marker([samples[0].la, samples[0].lo], { icon: endIcon(false), title: $t('Partenza'), keyboard: false }).addTo(map);
    L.marker([last.la, last.lo], { icon: endIcon(true), title: $t('Arrivo'), keyboard: false }).addTo(map);
    map._cur = L.marker([samples[0].la, samples[0].lo], { icon: dotIcon('#111214'), zIndexOffset: 1000, interactive: false, keyboard: false }).addTo(map);
    // che cosa dicono i colori: accanto ai pulsanti che li cambiano, non sopra la mappa
    const legend = () => {
      const m = METRICS[metric], f = v => (metric === 'g' ? fmt2(v) : fmtInt(v)) + (metric === 'lean' ? '°' : '');
      $('#leg').innerHTML = `<i class="grad" style="background:${GRADIENT}"></i><span class="ends"><span>${f(tl.min)}</span><span>${f(tl.max)}${metric === 'lean' ? '' : ' ' + m.unit}</span></span>`;
    };
    if (tl.blind) $('#cmpMapLeg').insertAdjacentHTML('beforebegin', `<p class="small muted">${$t('Puntinato: senza GPS, posizione stimata dai sensori.')}</p>`);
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
    $$('#tabs [data-tab]').forEach(b => b.onclick = () => openTab(b.dataset.tab, true));
    $('#tabs').onkeydown = e => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return;
      const k = tabs.findIndex(t => t[0] === tab), n = tabs[(k + d + tabs.length) % tabs.length][0]; openTab(n); $('#t-' + n).focus({ preventScroll: true });
    };
    $('#r3Btn').onclick = e => replay(e.currentTarget);
    // il giro appena finito contro il fantasma (o già messo a confronto): si ricarica da solo
    const [who, ...ids] = (sessionStorage.getItem('piega_cmp') || '').split('|');
    afterPaint(async () => {
      if (dead) return;
      findCurves(); openTab(tab); loadPhotos();
      // (cmpBack: «Rivedi in 3D» toccato in quel momento li aspetta, se no si apriva senza il giro a confronto)
      if (who === ride.id && me.id) await (cmpBack = (async () => { for (const id of ids.filter(Boolean).slice(0, 2)) await compareWith({ id }).catch(() => {}); })()); else if (who && who !== ride.id) sessionStorage.removeItem('piega_cmp');
      if (mine) complete();
    });
  }
  function setCursor(i) {
    cursor = i; const p = samples[i];
    map._cur.setLatLng([p.la, p.lo]);
    $('#ro').innerHTML = `<div><b>${fmtInt(p.s)}</b><span>km/h</span></div><div class="${p.l < -1 ? 'cl' : p.l > 1 ? 'cr' : ''}"><b>${fmtInt(Math.abs(p.l))}°</b><span>${p.l < -1 ? $t('a sinistra') : p.l > 1 ? $t('a destra') : $t('di piega')}</span></div><div><b>${fmt2(Math.hypot(p.gx, p.gy))}</b><span>G</span></div><div><b>${fmtKm(cum[i])}</b><span>km · ${fmtDur(p.t / 1000)}</span></div>`;
    // il distacco sta su una riga sua, sempre alta uguale: accanto agli altri numeri con due giri usciva dallo schermo
    $('#gapRo').innerHTML = cmps.filter(c => c.m.stretches.length).map(c => { const g = c.m.gainA[i], on = isFinite(g); return `<span><i class="sq" style="background:${c.color}"></i>${on ? `<b style="color:${g >= 0 ? 'var(--ok)' : 'var(--bad)'}">${signed(g)}</b> ${g >= 0 ? $t`su ${esc(c.name)}` : $t`da ${esc(c.name)}|distacco`}` : $t`${esc(c.name)} non passa di qui`}</span>`; }).join('');
    rib?.setCursor(i); gain?.setCursor(i); detail.forEach(c => c.setCursor(i - dOff)); gg?.set(p);
  }
  // portare gli occhi su un pezzo della pagina; la mappa di solito è già lì (resta ferma in alto), e allora non ci si muove
  const reveal = el => el?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  const toMap = () => { const r = $('#map').getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight - 60) reveal($('.mbar')); };
  // senza animazione: se si cambia pagina a metà zoom Leaflet va in errore
  const fly = (i0, i1, pad = 40) => map.fitBounds(L.latLngBounds(samples.slice(i0, i1 + 1).map(p => [p.la, p.lo])), { padding: [pad, pad], maxZoom: 17, animate: false });

  // toccata una scheda in fondo allo schermo, la pagina sale fin lì: altrimenti quello che si è aperto resterebbe sotto
  function openTab(k, show) {
    tab = k; remember('tab', k); if (show && $('#tabs').getBoundingClientRect().top > innerHeight * 0.55) reveal($('#tabsAt'));
    for (const [t] of tabs) { const on = t === k, b = $('#t-' + t); b.classList.toggle('on', on); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('#p-' + t).hidden = !on; }
    if (done.has(k)) return;
    done.add(k); ({ curve: drawCurves, guida: drawStyle, strada: drawRoad, confronto: drawCompare })[k]();
  }
  const body = () => bd ||= rideBody(samples, cv, ride.bike_look);      // quanto ci si sporge, curva per curva
  function findCurves() {
    cv = curves(samples); bd = null; sc = rideScore(samples, cv);
    if ($('#trust')) $('#trust').innerHTML = trustHtml(leanTrust(samples, cv, track?.quality), track);
    if (ride.curves == null) $('#stCv b').textContent = fmtInt(cv.length);
    if (ride.score == null && sc.n >= 3) $('#stVote b').textContent = voteTxt(sc.avg);
    const top = d => { const c = cv.filter(x => x.dir === d).sort((a, b) => b.lean - a.lean)[0]; return c ? [{ i: c.apex, lean: c.lean, dir: d }] : []; };
    rib.setPeaks([...top(-1), ...top(1)]);
    let best = 0; cv.forEach((c, k) => { if (c.lean > cv[best].lean) best = k; }); dSel = cv.length ? Math.min(recall('sel', best), cv.length - 1) : -1;
  }

  // ------------------------------------------------------------------ Curve
  let cvSort = recall('sort', 'order'), cvAll = recall('all', false);
  const fmtS = v => fmt1(v).replace(/,0$/, '');
  // da quando si comincia a frenare (o dall'inizio) alla fine della curva
  const start = c => c.brake ? Math.min(c.brake.b0, c.i0) : c.i0;
  // dettaglio di una curva: velocità e piega/frenata da 3 s prima della frenata a 4 s dopo l'uscita
  function showCurve(k, { move = false } = {}) {
    const box = $('#cvD');
    if (!cv.length) { box.innerHTML = emptyBox($t('Nessuna curva con più di 12° di piega.')); return; }
    remember('sel', dSel = (k + cv.length) % cv.length);
    const c = cv[dSel], b0 = start(c); let i0 = b0, i1 = c.i1;
    while (i0 > 0 && samples[i0].t > samples[b0].t - 3000) i0--;
    while (i1 < samples.length - 1 && samples[i1].t < samples[c.i1].t + 4000) i1++;
    const win = samples.slice(i0, i1 + 1), x = win.map(p => p.t - win[0].t), gas = reopenAfter(samples, c), br = curveBrakes(samples, c), parts = [];
    // sotto 0,35 G può essere solo gas chiuso (freno motore): non si può dire "freni"
    if (br.entry) parts.push(br.entry.g >= BRAKE_G
      ? `${$t`freni ${fmt2(br.entry.g)} G da ${fmtInt(br.entry.v)} km/h`} ${br.entry.inside ? $t('e continui a frenare dentro la curva') : $t('e rilasci prima di piegare')}`
      : `${$t`rallenti ${fmt2(br.entry.g)} G (gas chiuso o un filo di freno) da ${fmtInt(br.entry.v)} km/h`} ${br.entry.inside ? $t('e continui anche dentro la curva') : $t('e smetti prima di piegare')}`);
    else parts.push($t('entri senza rallentare'));
    const by = body().list[dSel]; parts.push($t`${fmtInt(c.lean)}° alla corda a ${fmtInt(c.vMin)} km/h${by ? $t`, corpo ${bodyWord(by.cm)} (±${by.err})` : ''}`);
    if (br.mid) parts.push(br.mid.g >= BRAKE_G ? $t`poi freni di nuovo a metà curva (${fmt2(br.mid.g)} G)` : $t`poi rallenti di nuovo a metà curva (${fmt2(br.mid.g)} G, gas chiuso o freno)`);
    parts.push(gas == null ? $t('non riapri il gas in uscita') : gas <= 0.3 ? $t('riapri il gas già alla corda') : $t`riapri il gas ${fmtS(gas)} s dopo la corda`);
    parts.push($t`esci a ${fmtInt(c.vOut)} km/h`);
    const side = ink(c.dir < 0 ? 'left' : 'right'), on = i => setCursor(i0 + i), xl = `${fmtS(x[x.length - 1] / 1000)} s`;
    // gli altri giri sulla stessa curva: si leggono nello stesso punto della strada, non allo stesso istante
    const oth = cmps.map(o => ({ o, r: onCurve(o, c) })).filter(q => q.r);
    const row = (name, col, lean, v, out, dt) => `<div role="row"><span role="cell"><i style="background:${col}"></i>${esc(name)}</span><b role="cell">${fmtInt(lean)}°</b><b role="cell">${fmtInt(v)}</b><b role="cell">${fmtInt(out)}</b><b role="cell"${dt == null ? '' : ` style="color:${dt > 0.05 ? 'var(--ok)' : dt < -0.05 ? 'var(--bad)' : 'inherit'}"`}>${dt == null ? '' : signed(dt)}</b></div>`;
    box.innerHTML = `<div class="cvhead"><button class="btn icon ghost" id="cvPrev" aria-label="${$t('Curva precedente')}">${I.back}</button>
      <h3>${$t`Curva ${dSel + 1} di ${cv.length} · <span class="nob">${c.dir > 0 ? $t('destra') : $t('sinistra')} ${fmtInt(c.lean)}°</span>`}</h3>
      <button class="btn icon ghost" id="cvNext" aria-label="${$t('Curva successiva')}">${I.fwd}</button></div>
      <p id="cvTxt">${esc(cap(parts.join(', ')))}.</p>
      ${voteHtml(sc.list[dSel])}
      ${oth.length ? `<div class="cmpc" role="table" aria-label="${$t('Questa curva nei giri a confronto')}"><div role="row"><span role="columnheader">${$t('Stessa curva')}</span><span role="columnheader">${$t('piega')}</span><span role="columnheader">${$t('minima')}</span><span role="columnheader">${$t('uscita')}</span><span role="columnheader">${$t('distacco')}</span></div>${row($t('Questo giro'), 'var(--text)', c.lean, c.vMin, c.vOut, null)}${oth.map(q => row(q.o.name, q.o.color, q.r.lean, q.r.vMin, q.r.vOut, q.r.gain)).join('')}</div>` : ''}
      <div class="chart cvc" id="cvS"></div><div class="chart cvc" id="cvL"></div><div class="chart cvc" id="cvG"></div>
      ${oth.length ? `<div class="legend"><span><i style="background:var(--text)"></i>${$t('questo giro')}</span>${oth.map(q => `<span><i style="background:${q.o.color}"></i>${esc(q.o.name)}</span>`).join('')}</div>` : ''}
      <div class="row"><button class="btn grow" id="cvFilm">${I.play} ${$t('Video')}</button><button class="btn grow" id="cvList">${$t('Tutte le curve')}</button></div>
      ${mine ? `<p class="small muted">${$t('Il telefono ha preso un colpo o il supporto si è girato? <button class="lnk" id="cvBad">Togli questa piega</button>')}</p>` : ''}`;
    $('#cvList').onclick = () => { const on = $('#curves .item.on'); on ? on.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' }) : reveal($('#curves')); };
    $('#cvFilm').onclick = e => replay(e.currentTarget, true);
    if ($('#cvBad')) $('#cvBad').onclick = async () => {
      if (!(await confirmBox($t`Togliere la piega di questa curva, ${fmtInt(c.lean)}°? Quel tratto non entra più nei massimi. Il giro resta, e puoi rimetterla da «Altre azioni».`, $t('Toglila')))) return;
      try { await api.skipLean(ride.id, [samples[c.i0].t - 1000, samples[c.i1].t + 1000]); toast($t('Tolta: ho rifatto i massimi')); refresh(); } catch (er) { toast(api.errText(er)); }
    };
    detail.forEach(d => d.destroy()); dOff = i0;
    const band = [samples[c.i0].t - win[0].t, samples[c.i1].t - win[0].t], of = (o, f) => win.map((_, i) => { const j = o.at[i0 + i]; return j < 0 ? null : f(o.samples[j]); });
    detail = [
      // tre misure, tre grafici sullo stesso tempo, ognuno con la sua unità: prima G e gradi stavano sulla stessa scala
      lineChart($('#cvS'), { x, band, xLabel: '', yLabel: $t('Velocità, km/h'), onCursor: on, series: [...oth.map(q => ({ y: of(q.o, p => p.s), color: q.o.color, width: 1.4 })), { y: win.map(p => p.s), color: ink('text'), width: 2 }] }),
      lineChart($('#cvL'), { x, band, xLabel: '', yLabel: c.dir > 0 ? $t('Piega a destra, gradi') : $t('Piega a sinistra, gradi'), onCursor: on, series: [...oth.map(q => ({ y: of(q.o, p => Math.abs(p.l)), color: q.o.color, width: 1.4 })), { y: win.map(p => Math.abs(p.l)), color: side, width: 2 }] }),
      lineChart($('#cvG'), { x, band, xLabel: xl, yLabel: $t('G: sopra acceleri, sotto rallenti'), symmetric: true, onCursor: on, series: [{ y: win.map(p => p.gy), color: ink('text'), width: 1.6 }] }),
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
    box.innerHTML = `<div class="xh ru"><h3>${$t('Tutte le curve')}</h3>${cv.length > 1 ? `<select id="cvSort" aria-label="${$t('Ordine')}">${[['order', $t('In ordine')], ['lean', $t('Più piegate')], ['brake', $t('Frenate più forti')], ['vote', $t('Da rivedere')]].map(([k, t]) => `<option value="${k}"${cvSort === k ? ' selected' : ''}>${t}</option>`).join('')}</select>` : ''}</div>
      <p class="small muted">${$t`${cv.length} oltre i 12°: ${cv.length - nR} a sinistra, ${nR} a destra. Toccane una per aprirla.`}</p>
      <div class="list">${shown.map(({ c, k }) => `<button class="item curve${k === dSel ? ' on' : ''}" data-ci="${k}">
        <span class="cnum ${c.dir > 0 ? 'r' : 'l'}">${k + 1}</span>
        <div class="grow"><div class="t">${c.dir > 0 ? $t('Destra') : $t('Sinistra')} · ${fmtInt(c.lean)}° <span class="small muted">km ${fmtKm(c.d)}</span></div>
        <div class="s">${fmtInt(c.vIn)} → ${fmtInt(c.vMin)} → ${fmtInt(c.vOut)} km/h${c.brake ? ` · ${c.brakeG >= BRAKE_G ? $t`frenata ${fmt2(c.brakeG)} G da ${fmtInt(c.brake.v)} km/h` : $t`rallenti ${fmt2(c.brakeG)} G da ${fmtInt(c.brake.v)} km/h`}${c.brake.trail ? $t(', anche dentro la curva') : $t`, ${fmtInt(c.brake.from)} m prima`}` : ''}</div></div>
        ${sc.list[k] ? `<div class="k"><b>${voteTxt(sc.list[k].score)}</b><span>${$t('voto')}</span></div>` : ''}</button>`).join('')}</div>
      ${list.length > 8 ? `<button class="btn block" id="cvMore">${cvAll ? $t('Mostra meno') : $t`Mostra tutte (${list.length})`}</button>` : ''}`;
    if (box.querySelector('#cvSort')) box.querySelector('#cvSort').onchange = e => { remember('sort', cvSort = e.target.value); listCurves(); };
    if (box.querySelector('#cvMore')) box.querySelector('#cvMore').onclick = () => { remember('all', cvAll = !cvAll); listCurves(); if (!cvAll) box.scrollIntoView({ block: 'start' }); };
    // la curva si apre in cima alla scheda, sotto la mappa; «Tutte le curve» riporta a questa riga
    box.querySelectorAll('[data-ci]').forEach(b => b.onclick = () => { showCurve(+b.dataset.ci, { move: true }); reveal($('#tabsAt')); });
  }

  // ------------------------------------------------------------------ Guida
  function drawStyle() {
    const box = $('#p-guida'), best = bestStretch(samples, cv), lt = leanTime(samples), by = body();
    const sum = a => a.reduce((x, y) => x + y, 0), tot = sum(lt.left) + sum(lt.right), max = Math.max(...lt.left, ...lt.right, 1), rows = [0, 1, 2, 3, 4].filter(k => lt.left[k] + lt.right[k] >= 0.5);
    const sec = v => v < 0.5 ? '' : v < 90 ? `${Math.round(v)} s` : `${Math.round(v / 60)} min`;
    // il cerchio G per primo: in fondo, sotto a tutto il resto, non lo trovava nessuno
    box.innerHTML = `<h3 class="first">${$t('Cerchio G')}</h3><div class="gg" id="gg"></div>
      <div class="legend mid"><span><i style="background:var(--max)"></i>${$t('G massima usata')}</span><span id="ggCmpLeg"></span></div>
      <p class="small muted"><span id="ggNote"></span> ${$t('G laterale calcolata (velocità × imbardata), longitudinale misurata.')}</p>
      ${own ? '<div id="coach"></div>' : ''}
      <h3>${$t('Voto di guida pulita')}</h3><div id="style">${sc.n >= 3 ? `<div class="vote-sum"><b>${fmt1(sc.avg)}</b><div><div class="muted">${sc.left != null && sc.right != null ? $t`Media di ${sc.n} curve: <span class="cl">sinistra ${fmt1(sc.left)}</span>, <span class="cr">destra ${fmt1(sc.right)}</span>.` : $t`Media di ${sc.n} curve.`} ${$t('Conta quanto sei fluido: andare più forte o piegare di più non lo alza.')}</div></div></div>` : `<p class="muted">${$t('Troppo poche curve per un voto.')}</p>`}
      ${by.left || by.right || by.all ? `<h3>${$t('Quanto ti sporgi')}</h3><div class="lean2" id="body">${[[by.left, 'l', $t('a sinistra')], [by.right, 'r', $t('a destra')]].map(([q, k, n]) => `<p class="${k}"><b>${q ? Math.abs(Math.round(q.cm)) : '–'}<small>cm</small></b><span>${q ? (Math.round(q.cm) ? (q.cm > 0 ? $t('dentro') : $t('fuori')) : $t('in linea')) + ', ' : ''}${n}</span></p>`).join('')}</div>
        ${bodyStrip(by.left, by.right)}<div class="cmends" aria-hidden="true"><span>${$t('10 fuori')}</span><span>0</span><span>10</span><span>${$t('20 cm dentro')}</span></div>
        <p class="small muted">${$t`Dove sta il baricentro del corpo rispetto alla moto, in curva: stima, ±${(by.all || by.left || by.right).err} cm. <button class="lnk" id="bodyHow">Come si calcola</button>`}</p>` : ''}
      ${best ? `<button class="item" id="best10"><div class="grow"><div class="t">${$t('I 10 km più guidati')}</div><div class="s wrap">${$t`${curvesText(best.curves)}, dal km ${fmtInt(best.from / 1000)} al ${fmtInt((best.from + best.len) / 1000)}. Tocca per vederli sulla mappa.`}</div></div>${I.next}</button>` : ''}</div>
      ${rows.length && tot >= 20 ? `<h3>${$t('Tempo a ogni piega')}</h3><div class="ltime" role="table" aria-label="${$t('Tempo passato a ogni piega')}">${rows.map(k => `<div role="row"><span class="v" role="cell">${sec(lt.left[k])}</span><i class="l" style="--w:${lt.left[k] / max}"></i><b role="cell">${k === 4 ? '50°+' : `${(k + 1) * 10}-${(k + 2) * 10}°`}</b><i class="r" style="--w:${lt.right[k] / max}"></i><span class="v" role="cell">${sec(lt.right[k])}</span></div>`).join('')}</div>` : ''}
      <div id="tyre"></div>`;
    if ($('#bodyHow')) $('#bodyHow').onclick = () => sheet(bodyHelp(by.rough));
    if (best) $('#best10').onclick = () => { setCursor(best.i0); fly(best.i0, best.i1, 30); toMap(); };
    gg = ggChart($('#gg'), samples); gg.set(samples[cursor]); refG();
    const il = gg.inLean;
    if (il) $('#ggNote').textContent = $t`In piega oltre 12° rallenti (gas chiuso o freno) il ${Math.round(il.brake * 100)}% del tempo, acceleri il ${Math.round(il.accel * 100)}%.`;
    // il coach, solo per i propri giri: chi guarda quello di un altro non ha niente da allenare
    if ($('#coach')) rideCoachBox($('#coach'), { ride, samples, cv, sc, alive: () => !dead && !!$('#coach'), open: i => { openTab('curve'); showCurve(i, { move: true }); reveal($('#tabsAt')); } });
    if (own && ride.bike_id && (ride.max_lean_left || ride.max_lean_right)) garage().then(list => {
      const b = list.find(q => q.id === ride.bike_id), el = $('#tyre'); if (dead || !el || !b) return;
      el.innerHTML = $t('<h3>Bordo della gomma dietro</h3>') + (b.tyre_w ? `${tyreHtml(b.tyre_w, ride.max_lean_left, ride.max_lean_right)}<p class="small muted">${$t`Quanto ne resta mai toccato in questo giro, con la ${b.tyre_w} della ${esc(b.name)}. Stima grossolana, può sbagliare di un centimetro: conta solo la piega, non pressione, peso e profilo.`}</p>`
        : `<p class="small muted">${$t`Scrivi nel <a href="#/garage">garage</a> quanto è larga la gomma della ${esc(b.name)} e stimo quanto bordo ti resta.`}</p>`);
    });
  }
  const garage = () => bikes ? Promise.resolve(bikes) : api.garage().catch(() => []).then(l => (bikes = l));
  const refG = () => { if (!gg) return; gg.setRef(cmps[0]?.samples || null); if ($('#ggCmpLeg')) $('#ggCmpLeg').innerHTML = cmps[0] ? `<i style="background:${cmps[0].color}"></i>${esc(cmps[0].name)}` : ''; };

  // ------------------------------------------------------------------ Strada: strade belle, foto, rifarlo, meteo
  function drawRoad() {
    $('#p-strada').innerHTML = `<h3 class="first">${$t('Strade belle di questo giro')}</h3><div id="roads">${waitBox($t('Cerco le strade…'))}</div><div id="shots"></div>
      ${!me.id ? '' : `<h3>${$t('Rifarlo')}</h3>` + (isComputer() ? `<p class="muted">${$t('Dal telefono, apri questo giro e tocca «Seguilo sul cruscotto»: la strada compare davanti a te mentre guidi.')}</p>` : `<p class="muted">${$t('Sul cruscotto vedi la strada da seguire e quanto manca. Niente indicazioni di svolta.')}</p><button class="btn block" id="again">${$t('Seguilo sul cruscotto')}</button>`)}
      <p class="note small" id="wxNote"></p>`;
    if ($('#again')) $('#again').onclick = () => follow({ name: ride.title, kind: 'ride', id: ride.id, line: rideLine(samples) });
    drawShots(); drawWeather(); findRoads().then(drawRoads).catch(() => { if (!dead) $('#roads').innerHTML = `<p class="muted">${$t('Elenco delle strade non disponibile senza rete.')}</p>`; });
  }
  function drawWeather() {
    if (dead) return; const w = ride.weather;
    if ($('#meteo') && w) $('#meteo').textContent = ' · ' + weatherText(w);
    if ($('#wxNote') && w) $('#wxNote').innerHTML = $t`A metà giro ${esc(weatherText(w))}${w.p ? $t`, pioggia ${fmt1(w.p)} mm nell'ora` : ''}. Dati ${WEATHER_CREDIT}.`;
  }
  // le strade del catalogo percorse in questo giro (il conto si fa una volta per pagina)
  let roadsQ = null;
  const findRoads = () => roadsQ ||= loadRoads().then(({ list }) => roadsOf(samples, list)).then(r => (roads = r)).catch(e => { roadsQ = null; throw e; });
  async function drawRoads() {
    const box = $('#roads'); if (dead || !box) return;
    if (!roads.length) { box.innerHTML = `<p class="muted">${$t('Nessuna strada del <a href="#/esplora">catalogo</a> percorsa per intero in questo giro.')}</p>`; return; }
    const info = me.id ? await api.roadsInfo(roads.map(f => f.r.id)).catch(() => []) : []; if (dead) return;
    box.innerHTML = roads.map((f, k) => `<div class="rdone">${roadItem(f.r)}<p class="small">${$t`In questo giro <b>${curvesText(f.curves)}</b>, piega tipica <b>${fmtInt(f.lean)}°</b>, massima ${fmtInt(f.lean_max)}°${f.score != null ? $t`, voto ${fmt1(f.score)}` : ''}. <button class="lnk" data-see="${k}">Vedila sulla mappa</button>`}</p>${own ? `<div data-rev="${k}"></div>` : ''}</div>`).join('');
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
    el.innerHTML = `<div class="askbox"><button class="btn icon ghost" id="askX" aria-label="${$t('Chiudi')}">${I.close}</button><p>${$t`Hai fatto <b>${esc(roadName(f.r))}</b>. Com'era?`}</p><div id="askQ"></div></div>`;
    $('#askX').onclick = close;
    reviewBox($('#askQ'), f.r, {}, { quiet: true, onAll: () => setTimeout(() => { if (!dead) { close(); toast($t('Grazie: lo vede chi cerca strade lì.')); } }, 500) });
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
    photos.forEach((p, k) => { if (p.lat != null) L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', iconSize: [40, 40], iconAnchor: [20, 46], html: `<div class="shotpin"><img src="${esc(p.url)}" alt=""></div>` }), title: $t`Foto ${k + 1}`, zIndexOffset: 500 }).on('click', () => viewer(k)).addTo(map._shots); });
  }
  function drawShots() {
    const el = $('#shots'); if (!el) return;
    if (!photos.length && !mine) { el.innerHTML = ''; return; }
    const room = mine && photos.length < PHOTO_MAX;
    el.innerHTML = `<h3>${$t('Foto')}</h3>${photos.length ? `<div class="shots">${photos.map((p, k) => `<button data-k="${k}" aria-label="${p.t_ms != null ? $t`Foto ${k + 1}, dopo ${fmtDur(p.t_ms / 1000)}` : $t`Foto ${k + 1}`}"><img src="${esc(p.url)}" alt="" loading="lazy"></button>`).join('')}</div>` : `<p class="muted">${$t('Le foto finiscono sulla mappa nel punto in cui le hai scattate. Le vede solo chi può vedere il giro.')}</p>`}
      ${room ? `<label class="btn block" id="addShot">${I.plus} <span>${photos.length ? $t('Aggiungi altre foto') : $t('Aggiungi foto')}</span><input type="file" accept="image/*" multiple hidden></label>` : mine ? `<p class="small muted">${$t('Dodici foto: è il massimo per un giro.')}</p>` : ''}`;
    el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => viewer(+b.dataset.k));
    const inp = el.querySelector('#addShot input'); if (inp) inp.onchange = () => addShots([...inp.files]);
  }
  async function addShots(files) {
    const btn = $('#addShot'), list = files.slice(0, PHOTO_MAX - photos.length); let ok = 0, lost = 0, bad = 0, err = '';
    btn.classList.add('busy');
    for (const [n, f] of list.entries()) {
      btn.querySelector('span').textContent = $t`Carico ${n + 1} di ${list.length}…`;
      try { const info = await shotInfo(f), small = await shrink(f); let i = placeShot(info, samples, t0); if (i == null) { i = cursor; lost++; } const p = samples[i]; await api.addPhoto(ride.id, small, { t: Math.round(p.t), la: p.la, lo: p.lo }); ok++; } catch (e) { err = api.errText(e); bad++; }
    }
    await loadPhotos();
    // ciò che manca si dice per primo: chi crede di averle tutte qui potrebbe cancellarle dal telefono
    const over = files.length - list.length, some = ok === 1 ? $t('Foto aggiunta') : $t`${ok} foto aggiunte`, miss = [];
    if (bad) miss.push(bad === 1 ? $t('una non si è caricata: riprova con quella') : $t`${bad} non si sono caricate: riprova con quelle`);
    if (over) miss.push(over === 1 ? $t`una lasciata fuori, perché un giro ne tiene ${PHOTO_MAX}` : $t`${over} lasciate fuori, perché un giro ne tiene ${PHOTO_MAX}`);
    if (ok && miss.length) return toast(`${some}, ${miss.join('; ')}.`, 7000);
    // chi non porta scritta né l'ora né il posto va nel punto scelto: si può spostare dal pannello della foto
    toast(err && !ok ? err : lost ? (lost === 1 ? $t('Una foto non porta scritto dove è stata scattata: l\'ho messa nel punto scelto sulla mappa.') : $t`${lost} foto non portano scritto dove sono state scattate: le ho messe nel punto scelto sulla mappa.`) : some, lost ? 5500 : 2800);
  }
  function viewer(k) {
    sheet('', (el, close) => {
      const draw = () => {
        const p = photos[k], i = p.t_ms == null ? null : samples.findIndex(q => q.t >= p.t_ms);
        el.innerHTML = `<h2>${photos.length > 1 ? $t`Foto ${k + 1} di ${photos.length}` : $t('Foto del giro')}${i > 0 ? `, km ${fmtKm(cum[i])}` : ''}</h2>
          <div class="viewer"><img src="${esc(p.url)}" alt="${$t`Foto ${k + 1} del giro`}" width="${p.w || 4}" height="${p.h || 3}"></div>
          ${photos.length > 1 ? `<div class="row"><button class="btn grow" data-go="-1">${I.back} ${$t('Prima')}</button><button class="btn grow" data-go="1">${$t('Dopo')} ${I.fwd}</button></div>` : ''}
          ${mine ? `<div class="stack"><button class="btn" id="phHere">${I.pin} ${$t('Spostala nel punto scelto sulla mappa')}</button><button class="btn ghost danger" id="phDel">${I.trash} ${$t('Elimina la foto')}</button></div>` : ''}`;
        el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { k = (k + +b.dataset.go + photos.length) % photos.length; draw(); });
        const run = async (fn, msg) => { close(); try { await fn(); await loadPhotos(); toast(msg); } catch (e) { toast(api.errText(e)); } };
        if (el.querySelector('#phHere')) el.querySelector('#phHere').onclick = () => { const q = samples[cursor]; run(() => api.movePhoto(p, { t: Math.round(q.t), la: q.la, lo: q.lo }), $t('Spostata')); };
        if (el.querySelector('#phDel')) el.querySelector('#phDel').onclick = async () => { close(); if (await confirmBox($t('Eliminare la foto? Non si potrà recuperare.'), $t('Elimina'), true)) run(() => api.deletePhoto(p), $t('Foto eliminata')); };
      };
      draw();
    });
  }

  // ------------------------------------------------------------------ Confronto sullo stesso tratto, con uno o due giri
  const keepCmp = () => sessionStorage.setItem('piega_cmp', [ride.id, ...cmps.map(c => c.ride.id)].join('|'));
  // come si chiama l'altro giro: chi guidava, se è di un altro; il titolo se è mio (la data, se si chiamano uguali)
  const rival = r => (r.owner_id !== ride.owner_id && r.profiles?.display_name ? `${r.profiles.display_name}, ${fmtDay(r.started_at)}` : r.title === ride.title ? fmtDate(r.started_at, false) : r.title);
  async function choose() {
    pickCompare(ride, cmps.map(c => c.ride.id), async other => { if (!other) return; const b = $('#cmpBtn'); if (b) { b.disabled = true; b.textContent = $t('Cerco i tratti in comune…'); } await compareWith(other); if (!dead) drawCompare(); });
  }
  async function compareWith(other) {
    const t = other.track ? other : await api.getRide(other.id).catch(() => null), s2 = decode(t?.track);
    if (dead) return;
    if (s2.length < 2) return toast($t('Traccia non disponibile: riprova quando hai rete.'));
    // il confronto è il conto più lungo della pagina: prima si lascia chiudere il pannello
    await new Promise(r => afterPaint(r));
    if (dead || cmps.length >= 2 || cmps.some(c => c.ride.id === t.ride.id)) return;
    const m = matchTracks(samples, s2);
    const color = OTHER.map(ink).find(c => !cmps.some(x => x.color === c));
    cmps.push({ samples: s2, ride: t.ride, m, at: pairUp(m, cum, samples.length), color, name: rival(t.ride) });
    keepCmp(); changedCompare();
    if (!m.stretches.length) toast($t('Nessun tratto in comune con quel giro.'));
  }
  function changedCompare() {
    map._cmp.clearLayers();
    cmps.forEach((c, k) => {
      L.polyline(thin(c.samples, 2000).map(p => [p.la, p.lo]), { color: c.color, weight: 3, opacity: 0.6, dashArray: k ? '2 7' : '7 6', interactive: false }).addTo(map._cmp);
      // tratti in comune col primo: alone verde dove questo giro guadagna tempo, rosso dove ne perde
      if (!k) for (const st of c.m.stretches) for (const pc of st.pieces) L.polyline(pc.pts, { color: pc.gain > 0.3 ? ink('ok') : pc.gain < -0.3 ? ink('bad') : '#8a8a92', weight: 12, opacity: 0.35, interactive: false }).addTo(map._cmp).bringToBack();
    });
    $('#cmpMapLeg').innerHTML = cmps.map(c => `<span><i style="background:${c.color}"></i>${esc(c.name)}</span>`).join('') + (cmps[0]?.m.stretches.length ? `<span><i class="ok"></i>${$t('qui guadagni')}</span><span><i class="bad"></i>${$t('qui perdi')}</span>` : '');
    refG(); if (done.has('confronto')) drawCompare(); if (done.has('curve') && cv.length) showCurve(dSel); setCursor(cursor);
  }
  function drawCompare() {
    const box = $('#p-confronto'), on = cmps.filter(c => c.m.stretches.length); gain?.destroy(); gain = null;
    if (!cmps.length) {
      box.innerHTML = emptyBox($t('Metti accanto a questo un altro giro sulla stessa strada, tuo o di un amico: vedi curva per curva dove guadagni e dove perdi. Puoi metterne due.'), `<button class="btn" id="cmpBtn">${$t('Scegli un giro')}</button>`) + '<div id="cmpBox"></div>';
      $('#cmpBtn').onclick = choose; return;
    }
    // le curve dove si perde e si guadagna di più, rispetto al primo giro
    const worst = on.length ? cv.map((c, k) => ({ k, c, r: onCurve(on[0], c) })).filter(q => q.r).sort((a, b) => a.r.gain - b.r.gain) : [], pick = [...worst.slice(0, 3).filter(q => q.r.gain < -0.15), ...worst.slice(-3).reverse().filter(q => q.r.gain > 0.15)];
    box.innerHTML = `<div class="list" id="cmpWho">${cmps.map((c, k) => `<div class="item"><i class="sq" style="background:${c.color}"></i><div class="grow"><div class="t">${esc(c.ride.title)}</div><div class="s">${esc([c.ride.profiles?.display_name, fmtDate(c.ride.started_at, false)].filter(Boolean).join(' · '))}</div></div><button class="btn sm ghost" data-off="${k}">${$t('Togli')}</button></div>`).join('')}</div>
      <div class="row two">${cmps.length < 2 ? `<button class="btn grow" id="cmpBtn">${$t('Aggiungi un giro')}</button>` : ''}${on.length ? `<button class="btn grow" id="cmp3d">${I.play} ${$t('Affiancati in 3D')}</button>` : ''}</div>
      ${on.length ? `<div id="cmpD"><h3>${$t('Distacco lungo la strada')}</h3><p class="small muted">${$t('In secondi. Sopra lo zero sei davanti tu.')}</p><div class="chart" id="cD"></div></div>` : ''}
      ${pick.length ? `<h3>${$t('Dove cambia di più')}</h3><p class="small muted">${$t`Rispetto a ${esc(on[0].name)}, dalla frenata all'uscita.`}</p><div class="list">${pick.map(q => `<button class="item curve" data-cv="${q.k}"><span class="cnum ${q.c.dir > 0 ? 'r' : 'l'}">${q.k + 1}</span><div class="grow"><div class="t">${q.c.dir > 0 ? $t('Destra') : $t('Sinistra')} · km ${fmtKm(q.c.d)}</div><div class="s">${$t`tu ${fmtInt(q.c.lean)}° e ${fmtInt(q.c.vMin)} km/h, lì ${fmtInt(q.r.lean)}° e ${fmtInt(q.r.vMin)} km/h`}</div></div><div class="k"><b style="color:${q.r.gain > 0 ? 'var(--ok)' : 'var(--bad)'}">${signed(q.r.gain)}</b></div></button>`).join('')}</div>` : ''}
      <div id="cmpBox">${cmps.map((c, n) => !c.m.stretches.length ? `<p class="banner">${$t`${esc(c.name)}: nessun tratto in comune. I due giri non passano dalle stesse strade nello stesso verso.`}</p>`
        : `<h3>${$t`${c.m.stretches.length === 1 ? $t('Tratto in comune') : $t('Tratti in comune')} con ${esc(c.name)}`}</h3><div class="list">${c.m.stretches.map((st, k) => `<button class="item" data-st="${n}:${k}"><div class="grow"><div class="t">${c.m.stretches.length > 1 ? `${$t`Tratto ${k + 1} ·`} ` : ''}${fmtKm(st.len)} km</div>
          <div class="s wrap">${$t`tu ${fmtDur(st.tA)}, ${fmtInt(st.vA)} km/h di media, piega ${fmtInt(st.leanA)}° · lì ${fmtDur(st.tB)}, ${fmtInt(st.vB)} km/h, ${fmtInt(st.leanB)}°`}</div></div>
          <div class="k"><b style="color:${st.gain > 0.5 ? 'var(--ok)' : st.gain < -0.5 ? 'var(--bad)' : 'inherit'}">${signed(st.gain)}</b> <span>${st.gain >= 0 ? $t('vantaggio') : $t('ritardo')}</span></div></button>`).join('')}</div>`).join('')}</div>`;
    if ($('#cmpBtn')) $('#cmpBtn').onclick = choose;
    if ($('#cmp3d')) $('#cmp3d').onclick = e => replay(e.currentTarget);
    box.querySelectorAll('[data-off]').forEach(b => b.onclick = () => { cmps.splice(+b.dataset.off, 1); keepCmp(); changedCompare(); });
    box.querySelectorAll('[data-cv]').forEach(b => b.onclick = () => { openTab('curve'); showCurve(+b.dataset.cv, { move: true }); reveal($('#tabsAt')); });
    box.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { const [n, k] = b.dataset.st.split(':'), st = cmps[n].m.stretches[k]; setCursor(st.iA0); fly(st.iA0, st.iA1, 30); toMap(); });
    if (on.length) { gain = lineChart($('#cD'), { x: cum, yLabel: 's', symmetric: true, onCursor: setCursor, series: on.map(c => ({ y: Array.from(c.m.gainA), color: c.color, width: 2 })) }); gain.setCursor(cursor); }
  }

  // ------------------------------------------------------------------ replay 3D (si scarica solo quando serve)
  async function replay(b, film = false) {
    // data-busy: se intanto arrivano dati nuovi la pagina non si ridisegna (js/app.js), se no il tocco andrebbe perso. Il giro a confronto
    // che si sta ancora scaricando si aspetta, ma non più di qualche secondo: con una rete lenta il replay parte senza
    b.disabled = true; b.dataset.busy = '1';
    try {
      const [{ openReplay }] = await Promise.all([import('../replay3d.js'), Promise.race([cmpBack, new Promise(r => setTimeout(r, 6000))])]);
      if (dead) return;
      if (!cv) findCurves();
      r3 = openReplay({
        samples, title: ride.title, at: cv[dSel] ? cv[dSel].apex : 0, film, look: ride.bike_look,
        compare: cmps.filter(c => c.m.stretches.length).map(c => ({ samples: c.samples, title: c.name, look: c.ride.bike_look })),
        pick: me.id ? () => new Promise(res => pickCompare(ride, cmps.map(c => c.ride.id), async other => {
          if (!other) return res(null);
          const t = await api.getRide(other.id).catch(() => null), s2 = decode(t?.track);
          if (s2.length < 2) { toast($t('Traccia non disponibile: riprova quando hai rete.')); return res(null); }
          res({ samples: s2, title: rival(t.ride), look: t.ride.bike_look });
        }).catch(() => { toast($t('Elenco non disponibile: riprova quando hai rete.')); res(null); })) : null,
      });
    } catch (e) { console.warn('replay', e); toast($t('Il replay 3D non si è caricato: riprova quando hai rete.')); }
    b.disabled = false; delete b.dataset.busy;
  }
  return () => { dead = true; r3?.destroy(); gain?.destroy(); detail.forEach(c => c.destroy()); gg?.destroy(); rib?.destroy(); map?.remove(); };
}
