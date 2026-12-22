// Giri: elenco, analisi, condivisione, confronto ed esplorazione dei giri pubblici.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, sheet, confirmBox, promptBox, share, shareFile, fmtKm, fmtDur, fmtDate, fmtInt, fmt1, fmt2, I, countUp, afterPaint, leanStrip } from '../ui.js';
import { nav, topbar, refresh } from '../app.js';
import { decode, cumulative, thin, bodyLean, gaps, curves, toGPX, toCSV, matchTracks, reopenAfter, curveBrakes, bestStretch, leanTime } from '../track.js';
import { rideScore, leanTrust } from '../score.js';
import { makeMap, coloredTrack, METRICS, dotIcon, legendControl, GRADIENT } from '../map.js';
import { lineChart, ggChart } from '../charts.js';
import { idb } from '../idb.js';
import { coachCard, rideCurveSummary, realRide } from '../coach.js';

// Il telefono misura solo quanto si rallenta: chiudendo il gas il freno motore dà già 0,1-0,25 G.
// Da 0,35 G in su è quasi sicuramente freno (non si sa se anteriore o posteriore).
const BRAKE_G = 0.35;

export function rideItem(r, { showOwner } = {}) {
  const sub = [fmtDate(r.started_at), r.place, showOwner && (r.profiles?.display_name || r.owner_name), r.groups?.name].filter(Boolean).map(esc).join(' · ');
  // i due massimi del giro sulla scala della piega (firma dell'identità, leanStrip in ui.js)
  // riga da tabella: titolo e data, poi i due massimi ai lati della scala della piega
  const L = r.max_lean_left || 0, R = r.max_lean_right || 0, lean = Math.max(L, R, r.max_lean || 0);
  const info = `${fmtKm(r.distance_m)} km · ${fmtDur(r.duration_s)} · max ${fmtInt(r.max_speed)} km/h${L || R ? '' : ` · piega ${fmtInt(lean)}°`}`;
  return `<a class="item ride" href="#/giro/${r.id}"><div class="grow"><div class="rt"><span class="t">${esc(r.title)}${r.visibility === 'public' ? ' <span class="pill">Pubblico</span>' : ''}</span></div><div class="s">${sub}</div><div class="s">${info}</div>${L || R ? `<div class="rl" role="img" aria-label="Piega massima ${fmtInt(L)}° a sinistra, ${fmtInt(R)}° a destra"><b class="l">${fmtInt(L)}°</b>${leanStrip(L, R)}<b class="r">${fmtInt(R)}°</b></div>` : ''}</div></a>`;
}

export async function viewRides(app) {
  const tab = sessionStorage.getItem('piega_rides_tab') || 'mine';
  const [mine, shared, pending] = await Promise.all([api.myRides(), api.sharedWithMe().catch(() => []), api.myPending()]);
  const list = tab === 'mine' ? mine : shared;
  app.innerHTML = `<div class="page">${topbar('Giri')}
    <div class="seg" role="tablist"><button data-t="mine" class="${tab === 'mine' ? 'on' : ''}">I miei (${mine.length})</button><button data-t="shared" class="${tab === 'shared' ? 'on' : ''}">Condivisi con me (${shared.length})</button></div>
    ${pending.length ? `<div class="banner" style="margin-top:12px">${pending.length === 1 ? '1 giro è' : pending.length + ' giri sono'} sul telefono in attesa di rete. <button class="btn sm" id="up">Carica ora</button></div>` : ''}
    <div class="list" style="margin-top:12px">${list.length ? list.map(r => rideItem(r, { showOwner: tab !== 'mine' })).join('') : `<p class="empty">${tab === 'mine' ? 'Nessun giro ancora. Dalla Home premi «Inizia un giro».' : 'Nessuno ti ha ancora condiviso un giro.'}</p>`}</div>
  </div>${nav('rides')}`;
  $$('[data-t]').forEach(b => b.onclick = () => { sessionStorage.setItem('piega_rides_tab', b.dataset.t); refresh(); });
  const up = $('#up');
  if (up) up.onclick = async () => { up.disabled = true; const n = await api.uploadPending(); toast(n ? 'Caricato' : 'Ancora niente rete'); refresh(); };
}

export async function viewRide(app, { params: [id] }) {
  const p = (await api.myPending()).find(x => x.id === id);
  if (p) {
    const clean = renderRide(app, { ride: { ...p.ride, owner_id: me.id, profiles: { display_name: me.profile?.display_name } }, track: p.track, pending: true });
    // appena il caricamento finisce, ricarica la pagina con le opzioni di condivisione
    const t = setInterval(async () => {
      if (document.querySelector('.r3d')) return;   // non sotto il replay 3D
      if (!(await idb.allPending()).some(x => x.id === id)) { clearInterval(t); location.hash === '#/giro/' + id && window.dispatchEvent(new HashChangeEvent('hashchange')); }
      else api.uploadPending();
    }, 3000);
    return () => { clearInterval(t); clean && clean(); };
  }
  const got = await api.getRide(id).catch(() => null);
  if (!got) {
    app.innerHTML = `<div class="page">${topbar('Giro', '#/giri')}<p class="empty">Giro non trovato o non condiviso con te.</p></div>${nav('rides')}`;
    return;
  }
  return renderRide(app, got);
}
export async function viewShared(app, { params: [token] }) {
  const got = await api.getSharedRide(token).catch(() => null);
  if (!got) { app.innerHTML = `<div class="page">${topbar('Giro')}<p class="empty">Link non valido o non più condiviso.</p><a class="btn" href="#/">Apri Piega</a></div>`; return; }
  // il proprietario va alla pagina completa (con le opzioni di condivisione)
  if (me.id && got.ride.owner_id === me.id) { location.replace('#/giro/' + got.ride.id); return; }
  return renderRide(app, { ...got, shared: true });
}

function renderRide(app, { ride, track, pending, shared }) {
  const samples = decode(track);
  const cum = cumulative(samples);
  const body = bodyLean(samples), hasK = samples.some(p => p.k != null);
  const holes = gaps(samples), holeMs = holes.reduce((a, g) => a + g.ms, 0);
  // le curve servono solo in fondo alla pagina: si calcolano dopo che la pagina è comparsa
  let cv = null, sc = null, dead = false;
  const own = me.id && ride.owner_id === me.id;
  let metric = 'speed', cmp = null;
  const fmtGain = g => `${g >= 0 ? '+' : '−'}${fmt1(Math.abs(g))} s`;
  const back = shared ? (me.id ? '#/' : null) : '#/giri';
  app.innerHTML = `<div class="page">
    <div class="top">${back ? `<a class="btn icon ghost" href="${back}" aria-label="Indietro">${I.back}</a>` : ''}<h1 id="ttl">${esc(ride.title)}</h1>${own && !pending ? `<button class="btn icon ghost" id="shareBtn" aria-label="Condividi">${I.share}</button>` : ''}${samples.length >= 2 || (own && !pending) ? `<button class="btn icon ghost" id="moreBtn" aria-label="Altre azioni">${I.more}</button>` : ''}</div>
    <p class="muted small" style="margin-top:-4px">${[fmtDate(ride.started_at), ride.place, ride.profiles?.display_name, ride.groups?.name ? 'Gruppo ' + ride.groups.name : null].filter(Boolean).map(esc).join(' · ')}${pending ? ' · <b>sul telefono, non ancora caricato</b>' : ''}</p>
    ${ride.max_lean_left || ride.max_lean_right ? `<div class="rhead paper"><div class="two"><div class="l"><small>max sx</small><b>${fmt1(ride.max_lean_left)}°</b></div><div class="r"><small>max dx</small><b>${fmt1(ride.max_lean_right)}°</b></div></div>${leanStrip(ride.max_lean_left, ride.max_lean_right)}</div><div class="trust" id="trust"></div>` : ''}
    <div class="stats" style="margin:12px 0">
      <div class="stat"><b class="cu">${fmtKm(ride.distance_m)}<small>km</small></b><span>Distanza</span></div>
      <div class="stat"><b>${fmtDur(ride.moving_s || ride.duration_s)}</b><span>In movimento</span></div>
      <div class="stat"><b class="cu">${fmtInt(ride.avg_speed)}<small>km/h</small></b><span>Media</span></div>
      <div class="stat"><b class="cu">${fmtInt(ride.max_speed)}<small>km/h</small></b><span>Velocità max</span></div>
      <div class="stat g"><b class="cu">${fmt2(ride.max_g_brake)}</b><span>G frenata max</span></div>
    </div>
    ${body != null ? `<p class="small muted body-note"><b class="${Math.abs(body) < 1.5 ? 'mid' : body > 0 ? 'in' : 'out'}">${body >= 0 ? '+' : '−'}${fmt1(Math.abs(body))}°</b> ${Math.abs(body) < 1.5 ? 'Nelle curve la moto ha piegato quanto richiesto dalla curva: corpo in linea con la moto.' : body > 0 ? 'Nelle curve la moto ha piegato meno di quanto richiesto dalla curva: il corpo stava dentro.' : 'Nelle curve la moto ha piegato più di quanto richiesto dalla curva: corpo fuori, o gomme larghe.'}</p>` : ''}
    ${holes.length ? `<p class="small muted gap-note"><b>Registrazione interrotta ${holes.length === 1 ? 'una volta' : holes.length + ' volte'}</b> (${holeMs < 90000 ? Math.round(holeMs / 1000) + ' s' : Math.round(holeMs / 60000) + ' min'} senza dati): app in secondo piano, schermo spento o GPS assente. Sulla mappa il tratto mancante è tratteggiato.</p>` : ''}
    ${own && !pending && samples.length >= 2 && realRide(ride) ? '<div id="aiBox" style="margin:12px 0"></div>' : ''}
    ${samples.length < 2 ? '<p class="empty">Traccia non disponibile.</p>' : `
    <button class="btn primary go r3-open" id="r3Btn">Rivedi in 3D <i aria-hidden="true">${I.play}</i></button>
    <div class="seg" id="met">${Object.entries(METRICS).map(([k, m]) => `<button data-m="${k}" class="${k === metric ? 'on' : ''}">${m.label}</button>`).join('')}</div>
    <div class="rgrid"><div class="rcol1">
    <div class="map" id="map" style="margin-top:8px"></div>
    <div class="legend" id="leg" style="margin-top:6px"><span><i class="round" style="background:#6fe0a0"></i>partenza</span><span><i class="round" style="background:#ff6b6b"></i>arrivo</span><span><i class="round" style="background:#111214"></i>punto scelto</span><span id="cmpMapLeg"></span></div>
    <div class="readout" id="ro"></div>
    </div><div class="rcol2">
    <div id="cvD"><h3>Curva</h3><p class="small muted">Cerco le curve…</p></div>
    <div class="legend"><span id="cmpLeg"></span></div>
    <div id="cmpD" hidden><h3>Distacco <span class="small" style="text-transform:none;letter-spacing:0">(secondi, sopra: questo giro in vantaggio)</span></h3><div class="chart" id="cD"></div></div>
    <h3>Cerchio G</h3><div class="gg" id="gg"></div>
    <p class="small muted" style="text-align:center;margin:2px 0 0">G laterale calcolata (velocità × imbardata), longitudinale misurata.</p>
    <div class="legend" style="justify-content:center"><span><i style="background:#ff2a3d"></i>G massima usata (bordo)</span><span id="ggCmpLeg"></span></div>
    <p class="small muted" id="ggNote" style="text-align:center;margin:4px 0 0"></p>
    </div></div>
    <button class="btn block" id="cmpBtn" style="margin-top:16px">Confronta con un altro giro</button>
    <div id="cmpBox"></div>
    <div id="style"></div>
    <h3>Curve</h3>
    <div id="curves"></div>`}
    ${shared && !me.id ? '<p class="banner info" style="margin-top:16px">Ti piace? Registra anche tu i tuoi giri con Piega. <a href="#/accedi">Crea un account</a></p>' : ''}
  </div>${me.id ? nav('rides') : ''}`;

  if (own && !pending) $('#shareBtn').onclick = () => shareSheet(ride);
  const more = $('#moreBtn');
  if (more) more.onclick = () => moreSheet(ride, { own: own && !pending, samples, track });
  countUp(app);
  if (samples.length < 2) return;
  if (own && !pending && realRide(ride)) coachCard($('#aiBox'), {
    kind: 'ride', rideId: ride.id, title: 'Analisi AI del giro',
    intro: 'Un istruttore di guida sportiva virtuale legge i numeri di questo giro e delle sue curve: come freni ed entri, come pieghi ed esci, e cosa provare al prossimo giro per andare più forte e più pulito.',
    body: () => ({ tipo: 'ride', ride_id: ride.id, curve: rideCurveSummary(samples, cv || (cv = curves(samples))) }),
  });
  let map = null, gg = null, r3 = null, detail = [], dOff = 0, dSel = -1;
  const charts = [];
  // mappa, grafici e curve subito dopo: la pagina compare senza aspettare i conti sulla traccia
  afterPaint(() => { if (!dead) build(); });
  return () => { dead = true; r3?.destroy(); charts.forEach(c => c.destroy()); detail.forEach(c => c.destroy()); if (gg) gg.destroy(); if (map) map.remove(); };

  function build() {
    const pts = thin(samples, 3000);
    map = makeMap($('#map'));
    const bounds = L.latLngBounds(pts.map(p => [p.la, p.lo]));
    map.fitBounds(bounds, { padding: [20, 20] });
    let tl = coloredTrack(map, pts, metric);
    const cmpLayer = L.layerGroup().addTo(map);
    L.marker([samples[0].la, samples[0].lo], { icon: dotIcon('#6fe0a0') }).addTo(map);
    L.marker([samples[samples.length - 1].la, samples[samples.length - 1].lo], { icon: dotIcon('#ff6b6b') }).addTo(map);
    const cursorMk = L.marker([samples[0].la, samples[0].lo], { icon: dotIcon('#111214'), zIndexOffset: 1000 }).addTo(map);
    const leg = legendControl(map);
    const legend = () => {
      const m = METRICS[metric], f = v => metric === 'g' ? fmt2(v) : fmtInt(v);
      leg.set(`<b>${m.label}</b><i class="grad" style="background:${GRADIENT}"></i><span class="ends"><span>${f(tl.min)}</span><span>${f(tl.max)} ${m.unit}</span></span>${tl.blind ? '<span class="est">senza GPS: posizione stimata</span>' : ''}`);
    };
    legend();
    $$('#met button').forEach(b => b.onclick = () => {
      metric = b.dataset.m; $$('#met button').forEach(x => x.classList.toggle('on', x === b));
      tl = coloredTrack(map, pts, metric, tl.layer); legend();
    });

    const ro = $('#ro');
    // dettaglio di una curva: velocità e piega/frenata da 3 s prima della frenata a 4 s dopo l'uscita
    const fmtS = v => fmt1(v).replace(/,0$/, '');
    const showCurve = (k, { fly = false } = {}) => {
      const box = $('#cvD');
      if (!cv.length) { box.innerHTML = '<h3>Curva</h3><p class="small muted">Nessuna curva con più di 12° di piega.</p>'; return; }
      dSel = (k + cv.length) % cv.length;
      const c = cv[dSel];
      const b0 = c.brake ? Math.min(c.brake.b0, c.i0) : c.i0;
      let i0 = b0, i1 = c.i1;
      while (i0 > 0 && samples[i0].t > samples[b0].t - 3000) i0--;
      while (i1 < samples.length - 1 && samples[i1].t < samples[c.i1].t + 4000) i1++;
      const win = samples.slice(i0, i1 + 1), x = win.map(p => p.t - win[0].t);
      const ro2 = reopenAfter(samples, c);
      const parts = [];
      const br = curveBrakes(samples, c);
      // sotto 0,35 G può essere solo gas chiuso (freno motore): non si può dire "freni"
      if (br.entry) parts.push(br.entry.g >= BRAKE_G
        ? `freni ${fmt2(br.entry.g)} G da ${fmtInt(br.entry.v)} km/h ${br.entry.inside ? 'e continui a frenare dentro la curva' : 'e rilasci prima di piegare'}`
        : `rallenti ${fmt2(br.entry.g)} G (gas chiuso o un filo di freno) da ${fmtInt(br.entry.v)} km/h ${br.entry.inside ? 'e continui anche dentro la curva' : 'e smetti prima di piegare'}`);
      else parts.push('entri senza rallentare');
      parts.push(`${fmtInt(c.lean)}° alla corda a ${fmtInt(c.vMin)} km/h`);
      if (br.mid) parts.push(br.mid.g >= BRAKE_G ? `poi freni di nuovo a metà curva (${fmt2(br.mid.g)} G)` : `poi rallenti di nuovo a metà curva (${fmt2(br.mid.g)} G, gas chiuso o freno)`);
      parts.push(ro2 == null ? 'non riapri il gas in uscita' : ro2 <= 0.3 ? 'riapri il gas già alla corda' : `riapri il gas ${fmtS(ro2)} s dopo la corda`);
      parts.push(`esci a ${fmtInt(c.vOut)} km/h`);
      box.innerHTML = `<div class="row" style="align-items:center;margin-top:8px"><button class="btn icon ghost" id="cvPrev" aria-label="Curva precedente">‹</button>
        <h3 class="grow" style="margin:0;text-align:center">Curva ${dSel + 1} di ${cv.length} · ${c.dir > 0 ? 'destra' : 'sinistra'} · ${fmtInt(c.lean)}°</h3>
        <button class="btn icon ghost" id="cvNext" aria-label="Curva successiva">›</button></div>
        <p class="small" id="cvTxt" style="margin:4px 0 8px">${esc(parts.join(', ').replace(/^./, m => m.toUpperCase()))}.</p>
        ${voteHtml(sc.list[dSel])}
        <div class="chart" id="cvS"></div>
        <div class="chart" id="cvL" style="margin-top:6px"></div>
        <div class="legend"><span><i style="background:#111214"></i>velocità</span><span><i style="background:#1f6fe0"></i>piega</span><span><i style="background:#9a9da5"></i>G ×100 (sotto: rallentamento)</span><span><i style="background:rgba(255,255,255,.25)"></i>curva</span></div>
        <div class="row" style="margin-top:8px"><button class="btn sm" id="cvFilm">${I.play} Video di questa curva</button>${own && !pending ? '<button class="btn sm ghost" id="cvBad">Piega sbagliata?</button>' : ''}</div>`;
      $('#cvFilm').onclick = e => replay(e.currentTarget, true);
      if ($('#cvBad')) $('#cvBad').onclick = async () => {
        if (!(await confirmBox(`Togliere questa curva (${fmtInt(c.lean)}°) dal conto? Serve se il telefono ha preso un colpo o il supporto si è girato. La piega di quel tratto non entra più nei massimi; il giro resta e puoi rimetterla da «Altre azioni».`, 'Toglila'))) return;
        try { await api.skipLean(ride.id, track, [...(track.skip || []), [samples[c.i0].t - 1000, samples[c.i1].t + 1000]]); toast('Tolta: ho rifatto i massimi'); refresh(); } catch (er) { toast(api.errText(er)); }
      };
      detail.forEach(d => d.destroy());
      dOff = i0;
      const band = [samples[c.i0].t - win[0].t, samples[c.i1].t - win[0].t];
      const on = j => setCursor(i0 + j), xl = `${fmtS(x[x.length - 1] / 1000)} s`;
      detail = [
        lineChart($('#cvS'), { x, band, xLabel: xl, yLabel: 'km/h', onCursor: on, series: [{ y: win.map(p => p.s), color: '#111214' }] }),
        lineChart($('#cvL'), { x, band, xLabel: xl, yLabel: '° / G×100', symmetric: true, onCursor: on, series: [
          { y: win.map(p => p.gy * 100), color: '#9a9da5', width: 1.3 }, { y: win.map(p => Math.abs(p.l)), color: '#1f6fe0' }] }),
      ];
      $('#cvPrev').onclick = () => showCurve(dSel - 1, { fly: true });
      $('#cvNext').onclick = () => showCurve(dSel + 1, { fly: true });
      $$('#curves [data-ci]').forEach(b => b.classList.toggle('on', +b.dataset.ci === dSel));
      if (fly) {
        // senza animazione: se si cambia pagina a metà zoom Leaflet va in errore
        map.fitBounds(L.latLngBounds(samples.slice(b0, c.i1 + 1).map(p => [p.la, p.lo])), { padding: [40, 40], maxZoom: 17, animate: false });
        setCursor(c.apex);
      }
    };
    gg = ggChart($('#gg'), samples);
    const il = gg.inLean;
    $('#ggNote').textContent = il ? `In piega oltre 12°: rallenti (gas chiuso o freno) il ${Math.round(il.brake * 100)}% del tempo, acceleri il ${Math.round(il.accel * 100)}%.` : '';
    function setCursor(i) {
      const p = samples[i];
      cursorMk.setLatLng([p.la, p.lo]);
      ro.innerHTML = `<div><b>${fmtInt(p.s)}</b><span>km/h</span></div><div><b style="color:${p.l < 0 ? 'var(--left)' : 'var(--right)'}">${fmtInt(Math.abs(p.l))}° ${p.l < -1 ? 'sx' : p.l > 1 ? 'dx' : ''}</b><span>piega</span></div><div><b>${fmt2(Math.hypot(p.gx, p.gy))}</b><span>G</span></div><div><b>${fmtKm(cum[i])}</b><span>km · ${fmtDur(p.t / 1000)}</span></div>${cmp && isFinite(cmp.m.gainA[i]) ? `<div><b style="color:${cmp.m.gainA[i] >= 0 ? 'var(--ok)' : 'var(--bad)'}">${fmtGain(cmp.m.gainA[i])}</b><span>distacco</span></div>` : ''}`;
      charts.forEach(c => c.setCursor(i));
      detail.forEach(c => c.setCursor(i - dOff));
      gg.set(p);
    }
    const mk = () => {
      charts.forEach(c => c.destroy()); charts.length = 0;
      if (cmp && cmp.m.stretches.length) charts.push(lineChart($('#cD'), { x: cum, yLabel: 's', symmetric: true, onCursor: setCursor, series: [
        { y: Array.from(cmp.m.gainA), color: '#7c4dff' }] }));
    };
    mk();
    setCursor(0);
    map.on('click', e => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < samples.length; i += 2) {
        const d = (samples[i].la - e.latlng.lat) ** 2 + (samples[i].lo - e.latlng.lng) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      setCursor(best);
    });

    // ------------------------------------------------ curve una per una
    const curvesBox = $('#curves');
    let cvSort = 'order', cvAll = false;
    // come si è guidato: voto di pulizia, tempo in piega, i 10 km migliori
    const drawStyle = () => {
      const box = $('#style'), best = bestStretch(samples, cv), lt = leanTime(samples);
      const sum = a => a.reduce((x, y) => x + y, 0), tot = sum(lt.left) + sum(lt.right), n1 = v => fmt1(v);
      if (sc.n < 3 && tot < 20) return;
      const max = Math.max(...lt.left, ...lt.right, 1), rows = [0, 1, 2, 3, 4].filter(k => lt.left[k] + lt.right[k] >= 0.5);
      const sec = v => v < 0.5 ? '' : v < 90 ? `${Math.round(v)} s` : `${Math.round(v / 60)} min`;
      box.innerHTML = `<h3>Come hai guidato</h3>
        ${sc.n >= 3 ? `<div class="vote-sum"><b>${n1(sc.avg)}</b><div><div class="t">Voto di guida pulita</div><div class="small muted">Media di ${sc.n} curve${sc.left != null && sc.right != null ? `: <span style="color:var(--left)">sinistra ${n1(sc.left)}</span>, <span style="color:var(--right)">destra ${n1(sc.right)}</span>` : ''}. Conta quanto sei fluido: andare più forte o piegare di più non lo alza.</div></div></div>
        ${sc.focus ? `<p class="focus"><b>Da allenare: ${sc.focus.what}</b>, in ${sc.focus.n} curve su ${sc.n}. ${sc.focus.how}</p>` : '<p class="focus"><b>Nessun difetto che si ripete.</b></p>'}` : ''}
        ${rows.length ? `<div class="ltime" role="table" aria-label="Tempo passato a ogni piega">${rows.map(k => `<div role="row"><span class="v" role="cell">${sec(lt.left[k])}</span><i class="l" style="--w:${lt.left[k] / max}"></i><b role="cell">${k === 4 ? '50°+' : `${(k + 1) * 10}-${(k + 2) * 10}°`}</b><i class="r" style="--w:${lt.right[k] / max}"></i><span class="v" role="cell">${sec(lt.right[k])}</span></div>`).join('')}</div><p class="small muted" style="margin:4px 0 0">Tempo passato a ogni piega, a sinistra e a destra.</p>` : ''}
        ${best ? `<button class="item" id="best10" style="width:100%;text-align:left;margin-top:12px"><div class="grow"><div class="t">I 10 km più guidati</div><div class="s">${best.curves} curve, dal km ${fmtInt(best.from / 1000)} al ${fmtInt((best.from + best.len) / 1000)}. Tocca per vederli.</div></div></button>` : ''}`;
      if (best) $('#best10').onclick = () => {
        setCursor(best.i0);
        map.fitBounds(L.latLngBounds(samples.slice(best.i0, best.i1 + 1).map(p => [p.la, p.lo])), { padding: [30, 30], animate: false });
        $('#map').scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    };
    const drawCurves = () => {
      if (dead) return;
      if (!cv) cv = curves(samples);
      if (!sc) { sc = rideScore(samples, cv); if ($('#trust')) $('#trust').innerHTML = trustHtml(leanTrust(samples, cv, track?.quality), track); drawStyle(); }
      // all'inizio si mostra la curva più piegata
      if (dSel < 0) { let best = 0; cv.forEach((c, k) => { if (c.lean > cv[best].lean) best = k; }); showCurve(best); }
      if (!cv.length) { curvesBox.innerHTML = '<p class="small muted">Nessuna curva con più di 12° di piega.</p>'; return; }
      const nR = cv.filter(c => c.dir > 0).length;
      const list = cv.map((c, k) => ({ c, k })).sort((a, b) => cvSort === 'lean' ? b.c.lean - a.c.lean : cvSort === 'brake' ? b.c.brakeG - a.c.brakeG : cvSort === 'vote' ? (sc.list[a.k]?.score ?? 99) - (sc.list[b.k]?.score ?? 99) : a.k - b.k);
      const shown = cvAll ? list : list.slice(0, 8);
      curvesBox.innerHTML = `<p class="small muted" style="margin-top:0">${cv.length} curve: ${nR} a destra, ${cv.length - nR} a sinistra. Tocca una curva per vederla sulla mappa.</p>
        <div class="seg" id="cvSort"><button data-s="order" class="${cvSort === 'order' ? 'on' : ''}">In ordine</button><button data-s="lean" class="${cvSort === 'lean' ? 'on' : ''}">Più piegate</button><button data-s="brake" class="${cvSort === 'brake' ? 'on' : ''}">Frenate</button><button data-s="vote" class="${cvSort === 'vote' ? 'on' : ''}">Voto</button></div>
        <div class="list" style="margin-top:8px">${shown.map(({ c, k }) => `<button class="item curve${k === dSel ? ' on' : ''}" data-ci="${k}">
          <span class="cnum ${c.dir > 0 ? 'r' : 'l'}">${k + 1}</span>
          <div class="grow"><div class="t">${c.dir > 0 ? 'Destra' : 'Sinistra'} · ${fmtInt(c.lean)}° <span class="small muted">km ${fmtKm(c.d)}</span></div>
          <div class="s">${fmtInt(c.vIn)} → ${fmtInt(c.vMin)} → ${fmtInt(c.vOut)} km/h${c.brake ? ` · ${c.brakeG >= BRAKE_G ? 'frenata' : 'rallenti'} ${fmt2(c.brakeG)} G da ${fmtInt(c.brake.v)} km/h${c.brake.trail ? ', anche dentro la curva' : `, ${fmtInt(c.brake.from)} m prima`}` : ''}</div></div>
          ${sc.list[k] ? `<div class="k"><b>${voteTxt(sc.list[k].score)}</b><span>voto</span></div>` : ''}</button>`).join('')}</div>
        ${list.length > 8 ? `<button class="btn block" id="cvMore" style="margin-top:8px">${cvAll ? 'Mostra meno' : `Mostra tutte (${list.length})`}</button>` : ''}`;
      curvesBox.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { cvSort = b.dataset.s; drawCurves(); });
      const more = curvesBox.querySelector('#cvMore');
      if (more) more.onclick = () => { cvAll = !cvAll; drawCurves(); };
      curvesBox.querySelectorAll('[data-ci]').forEach(b => b.onclick = () => {
        showCurve(+b.dataset.ci, { fly: true });
        $('#map').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    };
    curvesBox.innerHTML = '<p class="small muted">Cerco le curve…</p>';
    afterPaint(drawCurves);

    // ------------------------------------------------ confronto sullo stesso tratto
    const compareWith = async other => {
      $('#cmpBox').innerHTML = '<p class="small muted" style="margin:10px 0 0">Cerco i tratti in comune…</p>';
      const t = other.track ? other : await api.getRide(other.id).catch(() => null);
      const s2 = decode(t?.track);
      if (dead) return;
      if (s2.length < 2) { $('#cmpBox').innerHTML = ''; return toast('Quel giro non ha una traccia.'); }
      // il confronto è il conto più lungo della pagina: prima si lascia chiudere il pannello
      await new Promise(r => afterPaint(r));
      if (dead) return;
      const m = matchTracks(samples, s2);
      cmp = { samples: s2, ride: t.ride, m };
      cmpLayer.clearLayers();
      L.polyline(thin(s2, 2000).map(p => [p.la, p.lo]), { color: '#7c4dff', weight: 3, opacity: 0.6, dashArray: '6 6', interactive: false }).addTo(cmpLayer);
      // tratti in comune: alone verde dove questo giro guadagna tempo, rosso dove ne perde
      for (const st of m.stretches) for (const pc of st.pieces)
        L.polyline(pc.pts, { color: pc.gain > 0.3 ? '#6fe0a0' : pc.gain < -0.3 ? '#ff6b6b' : '#8a8a92', weight: 12, opacity: 0.45, interactive: false }).addTo(cmpLayer).bringToBack();
      const who = t.ride.owner_id !== ride.owner_id && t.ride.profiles?.display_name ? t.ride.profiles.display_name : fmtDate(t.ride.started_at, false);
      $('#cmpLeg').innerHTML = `<i style="background:rgba(124,77,255,.8)"></i>confronto: ${esc(t.ride.title)} (${esc(who)})`;
      $('#cmpMapLeg').innerHTML = `<i style="background:#7c4dff"></i>confronto (tratteggiato)${m.stretches.length ? ' · <i style="background:#6fe0a0"></i>qui guadagni · <i style="background:#ff6b6b"></i>qui perdi' : ''}`;
      const tot = m.stretches.reduce((a, st) => a + st.len, 0);
      $('#cmpBox').innerHTML = !m.stretches.length
        ? '<p class="banner" style="margin-top:10px">Nessun tratto in comune: i due giri non passano dalle stesse strade nello stesso verso.</p>'
        : `<p class="small muted" style="margin:10px 0 6px">${m.stretches.length === 1 ? 'Un tratto' : m.stretches.length + ' tratti'} in comune, ${fmtKm(tot)} km. Tempi da inizio a fine tratto; tocca un tratto per vederlo.</p>
          <div class="list">${m.stretches.map((st, k) => `<button class="item" data-st="${k}"><div class="grow"><div class="t">Tratto ${k + 1} · ${fmtKm(st.len)} km</div>
            <div class="s">questo giro ${fmtDur(st.tA)} (${fmtInt(st.vA)} km/h, piega ${fmtInt(st.leanA)}°) · confronto ${fmtDur(st.tB)} (${fmtInt(st.vB)} km/h, ${fmtInt(st.leanB)}°)</div></div>
            <div class="k"><b style="color:${st.gain > 0.5 ? 'var(--ok)' : st.gain < -0.5 ? 'var(--bad)' : 'inherit'}">${fmtGain(st.gain)}</b><span>${st.gain >= 0 ? 'vantaggio' : 'ritardo'}</span></div></button>`).join('')}</div>`;
      $$('#cmpBox [data-st]').forEach(b => b.onclick = () => {
        const st = m.stretches[+b.dataset.st];
        setCursor(st.iA0);
        map.fitBounds(L.latLngBounds(samples.slice(st.iA0, st.iA1 + 1).map(p => [p.la, p.lo])), { padding: [30, 30], animate: false });
        $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      $('#cmpD').hidden = !m.stretches.length;
      gg.setRef(s2);
      $('#ggCmpLeg').innerHTML = '<i style="background:#7c4dff"></i>confronto';
      mk(); setCursor(0);
      $('#cmpBtn').textContent = 'Cambia giro da confrontare';
      if (!m.stretches.length) toast('Nessun tratto in comune con quel giro.');
    };
    $('#cmpBtn').onclick = () => pickCompare(ride, other => { if (!other) return; sessionStorage.setItem('piega_cmp', ride.id + '|' + other.id); compareWith(other); });
    // appena finito un giro contro il fantasma: il confronto con quel giro è già pronto
    const [gh, ghRef] = (sessionStorage.getItem('piega_cmp') || '').split('|');
    // (la scelta resta finché si guarda questo giro: a caricamento finito la pagina si ridisegna,
    // anche più di una volta, e il confronto andava perso)
    if (gh === ride.id) compareWith({ id: ghRef }).catch(() => {}); else if (gh) sessionStorage.removeItem('piega_cmp');

    // ------------------------------------------------ replay 3D (scaricato solo quando serve)
    const cmpTitle = x => `${x.title} · ${fmtDate(x.started_at, false)}`;
    const replay = async (b, film = false) => {
      b.disabled = true;
      try {
        const { openReplay } = await import('../replay3d.js');
        if (dead) return;
        if (!cv) cv = curves(samples);
        r3 = openReplay({
          samples, title: ride.title, at: cv[dSel] ? cv[dSel].apex : 0, film,
          compare: cmp && cmp.m.stretches.length ? { samples: cmp.samples, title: cmpTitle(cmp.ride) } : null,
          pick: me.id ? () => new Promise(res => pickCompare(ride, async other => {
            if (!other) return res(null);
            const t = await api.getRide(other.id).catch(() => null), s2 = decode(t?.track);
            if (s2.length < 2) { toast('Traccia non disponibile: riprova quando hai rete.'); return res(null); }
            res({ samples: s2, title: cmpTitle(t.ride) });
          }).catch(() => { toast('Elenco non disponibile: riprova quando hai rete.'); res(null); })) : null,
        });
      } catch (e) { console.warn('replay', e); toast('Il replay 3D non si è caricato: riprova quando hai rete.'); }
      b.disabled = false;
    };
    $('#r3Btn').onclick = e => replay(e.currentTarget);
  }
}

const voteTxt = v => v >= 9.95 ? '10' : fmt1(v).replace(/,0$/, '');
function voteHtml(r) {
  if (!r) return '<p class="small muted" style="margin:0 0 8px">Curva troppo breve o con pochi dati: niente voto.</p>';
  return `<p class="cvote"><b>${voteTxt(r.score)}</b><span>${r.tip ? esc(r.tip.text.replace(/^./, m => m.toUpperCase())) + '.' : 'Curva pulita: niente da correggere.'}</span></p>`;
}
// quanto fidarsi dei gradi: misurati, col margine tipico, e cosa lo allarga in questo giro
const TRUST = { good: 'Misura buona', mid: 'Misura discreta', low: 'Da prendere con cautela', none: 'Piega non misurata' };
function trustHtml(t, track) {
  const skip = track?.skip?.length;
  const txt = t.level === 'none' ? '' : `Gradi misurati dal giroscopio, margine tipico ±${t.err}°.`;
  return `<p class="small"><i class="${t.level}"></i><b>${TRUST[t.level]}.</b> <span class="muted">${txt}${t.why.length ? ' ' + esc(t.why.join('; ').replace(/^./, m => m.toUpperCase())) + '.' : ''}${skip ? ` Hai tolto ${skip === 1 ? 'un tratto' : skip + ' tratti'} con la piega sbagliata.` : ''}</span></p>`;
}

// cb riceve il giro scelto, o null se si chiude il pannello senza scegliere
async function pickCompare(ride, cb) {
  const [mine, group, shared] = await Promise.all([
    me.id ? api.myRides() : [],
    ride.group_id && me.id ? api.groupRides(ride.group_id).catch(() => []) : [],
    me.id ? api.sharedWithMe().catch(() => []) : [],
  ]);
  const seen = new Set([ride.id]);
  // prima i giri che passano dalla stessa zona (i riquadri delle tracce si sovrappongono)
  const near = r => ride.min_lat != null && r.min_lat != null && r.max_lat >= ride.min_lat - 0.002 && r.min_lat <= ride.max_lat + 0.002
    && r.max_lon >= ride.min_lon - 0.003 && r.min_lon <= ride.max_lon + 0.003;
  const all = [...group, ...mine, ...shared].filter(r => !seen.has(r.id) && seen.add(r.id))
    .map(r => ({ ...r, near: near(r) })).sort((a, b) => (b.near - a.near) || (new Date(b.started_at) - new Date(a.started_at)));
  if (!all.length) { toast('Non ci sono altri giri da confrontare.'); return cb(null); }
  sheet(`<h2>Confronta con</h2><p class="small muted">Il confronto trova i tratti di strada percorsi da entrambi i giri, nello stesso verso, e misura chi ci ha messo meno.</p><div class="list">${all.map(r => `<button class="item" data-id="${r.id}" style="text-align:left;width:100%"><div class="grow"><div class="t">${esc(r.title)}${r.near ? ' <span class="pill">stessa zona</span>' : ''}</div><div class="s">${esc([fmtDate(r.started_at), r.profiles?.display_name].filter(Boolean).join(' · '))}</div></div><div class="k"><b>${fmtKm(r.distance_m)}</b><span>km</span></div></button>`).join('')}</div><button class="btn block" data-close style="margin-top:12px">Annulla</button>`,
    (el, close) => {
      el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { close(); cb(all.find(r => r.id === b.dataset.id)); });
      el.parentElement.addEventListener('click', e => { if (e.target === el.parentElement || e.target.closest('[data-close]')) cb(null); });
    });
}

// Qualità dei dati registrata col giro (giri da dicembre 2026): frequenze reali e GPS.
function qualityHtml(q) {
  const n = (x, d = 0) => x == null ? '–' : Number(x).toLocaleString('it-IT', { maximumFractionDigits: d });
  const lag = q.gps?.lag;
  return `<details class="small muted"><summary>Qualità dei dati</summary><p style="margin:6px 0 0">
    Sensori di movimento: ${n(q.imu?.hz, 1)} letture al secondo, ${n(q.imu?.gaps)} buchi oltre 50 ms (${n(q.imu?.lost_s, 1)} s).<br>
    GPS: ${n(q.gps?.hz, 2)} posizioni al secondo, precisione ${n(q.gps?.acc50, 1)} m (metà dei punti) / ${n(q.gps?.acc95, 1)} m (95%),
    ${n(q.gps?.no_speed)} senza velocità, ${n(q.gps?.coast)} estrapolate (galleria), ${n(q.gps?.rejected)} velocità scartate${lag ? `, ritardo ${n(lag.lag, 2)} s` : ''}.<br>
    ${q.blind ? `Senza GPS (posizione stimata): ${n(q.blind / 10, 1)} s.<br>` : ''}
    La G laterale è calcolata (velocità × imbardata), non misurata.</p></details>`;
}

// Azioni meno usate, in un pannello: GPX e CSV per tutti, il resto solo per il proprietario.
function moreSheet(ride, { own, samples, track }) {
  const quality = track?.quality;
  sheet(`<h2>Giro</h2><div class="stack">
    ${samples.length >= 2 ? `<button class="btn" id="gpxBtn">${I.share} Esporta GPX</button><button class="btn" id="csvBtn">${I.share} Esporta CSV (tutti i canali)</button>` : ''}
    ${quality ? qualityHtml(quality) : ''}
    ${own ? `<button class="btn" id="ren">Rinomina</button>
    <div id="bikeBox"></div>
    ${track?.skip?.length ? '<button class="btn" id="unskip">Rimetti le pieghe tolte</button>' : ''}
    ${ride.group_id ? '<p class="small muted" style="margin:0">Giro di gruppo: lo vedono tutti i membri del gruppo.</p>' : ''}
    <label class="check"><input type="checkbox" id="pub" ${ride.visibility === 'public' ? 'checked' : ''}><span><b>Pubblico</b><span class="small muted">Chiunque lo trova in Esplora.</span></span></label>
    <button class="btn danger" id="del">${I.trash} Elimina il giro</button>` : ''}
    <button class="btn" data-close>Chiudi</button></div>`, (el, close) => {
    const q = s => el.querySelector(s);
    const name = (ride.title || 'giro').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'giro';
    if (q('#gpxBtn')) q('#gpxBtn').onclick = async () => {
      await shareFile(new Blob([toGPX(ride, samples)], { type: 'application/gpx+xml' }), `${name}.gpx`);
    };
    if (q('#csvBtn')) q('#csvBtn').onclick = async () => {
      await shareFile(new Blob([toCSV(ride, samples)], { type: 'text/csv' }), `${name}.csv`);
    };
    if (!own) return;
    if (q('#unskip')) q('#unskip').onclick = async () => {
      close();
      try { await api.skipLean(ride.id, track, []); toast('Rimesse: ho rifatto i massimi'); refresh(); } catch (e) { toast(api.errText(e)); }
    };
    api.garage().then(bikes => {
      if (!bikes.length || !q('#bikeBox')) return;
      q('#bikeBox').innerHTML = `<label class="f">Moto<select id="rb"><option value="">Nessuna</option>${bikes.map(b => `<option value="${b.id}" ${b.id === ride.bike_id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>`;
      q('#rb').onchange = async e => {
        const v = e.target.value || null;
        try { await api.updateRide(ride.id, { bike_id: v }); ride.bike_id = v; toast('Salvato'); } catch (er) { e.target.value = ride.bike_id || ''; toast(api.errText(er)); }
      };
    }).catch(() => {});
    q('#ren').onclick = async () => {
      close();
      const t = await promptBox('Titolo del giro', { value: ride.title });
      if (!t) return;
      await api.updateRide(ride.id, { title: t }); ride.title = t; $('#ttl').textContent = t; toast('Rinominato');
    };
    q('#pub').onchange = async e => {
      const v = e.target.checked ? 'public' : 'private';
      try { await api.updateRide(ride.id, { visibility: v }); ride.visibility = v; toast(v === 'public' ? 'Ora è pubblico' : 'Non è più pubblico'); }
      catch (er) { e.target.checked = !e.target.checked; toast(api.errText(er)); }
    };
    q('#del').onclick = async () => {
      close();
      if (!(await confirmBox('Eliminare il giro? Non si potrà recuperare.', 'Elimina', true))) return;
      await api.deleteRide(ride.id); toast('Giro eliminato'); go('#/giri');
    };
  });
}

async function shareSheet(ride) {
  const link = location.origin + location.pathname + '#/s/' + ride.share_token;
  const render = async (el) => {
    const shares = await api.rideShares(ride.id);
    el.innerHTML = `<h2>Condividi</h2>
      <h3>Con un link</h3>
      <label class="check"><input type="checkbox" id="ls" ${ride.link_shared ? 'checked' : ''}><span><b>Chi ha il link può vederlo</b><span class="small muted">Anche senza account.</span></span></label>
      <button class="btn block" id="sl" style="margin-top:8px" ${ride.link_shared ? '' : 'disabled'}>${I.share} Manda il link</button>
      <h3>Con persone di Piega</h3>
      <form id="sf" class="row"><input type="text" id="su" placeholder="Nome utente" autocomplete="off" autocapitalize="none" class="grow" style="flex:1"><button class="btn primary">Condividi</button></form>
      <div class="list" style="margin-top:8px">${shares.map(s => `<div class="item"><div class="grow"><div class="t">${esc(s.profiles?.display_name)}</div><div class="s">@${esc(s.profiles?.username)}</div></div><button class="btn sm danger" data-un="${s.user_id}">Togli</button></div>`).join('') || '<p class="small muted">Non condiviso con nessuno.</p>'}</div>
      <button class="btn block" data-close style="margin-top:16px">Chiudi</button>`;
    el.querySelector('#ls').onchange = async e => {
      await api.updateRide(ride.id, { link_shared: e.target.checked }); ride.link_shared = e.target.checked;
      el.querySelector('#sl').disabled = !ride.link_shared;
    };
    el.querySelector('#sl').onclick = () => share({ title: ride.title, text: `Il mio giro «${ride.title}» su Piega`, url: link });
    el.querySelector('#sf').onsubmit = async e => {
      e.preventDefault();
      const u = el.querySelector('#su').value.trim(); if (!u) return;
      try { const p = await api.shareRideWith(ride.id, u); toast(`Condiviso con ${p.display_name}`); render(el); }
      catch (er) { toast(api.errText(er)); }
    };
    el.querySelectorAll('[data-un]').forEach(b => b.onclick = async () => { await api.unshareRide(ride.id, b.dataset.un); render(el); });
  };
  sheet('<p class="muted">Carico…</p>', el => render(el));
}

// --------------------------------------------------------------- esplora
export async function viewExplore(app) {
  const st = JSON.parse(sessionStorage.getItem('piega_explore') || '{}');
  const f = { q: '', sort: 'recent', near: false, radius: 50, period: 'all', min: '', ...st };
  app.innerHTML = `<div class="page">${topbar('Esplora')}
    <p class="muted small" style="margin-top:-4px">I giri che i piloti hanno reso pubblici.</p>
    <form id="ff" class="stack">
      <input type="search" id="q" placeholder="Cerca per titolo, luogo o pilota" value="${esc(f.q)}">
      <div class="row">
        <select id="sort" class="grow" style="flex:1"><option value="recent">Più recenti</option><option value="speed">Più veloci</option><option value="lean">Più piega</option><option value="distance">Più lunghi</option><option value="near">Più vicini a me</option></select>
        <select id="period" class="grow" style="flex:1"><option value="all">Sempre</option><option value="7">Ultima settimana</option><option value="30">Ultimo mese</option><option value="365">Ultimo anno</option></select>
      </div>
      <div class="row">
        <label class="check grow" style="flex:1;padding:8px 10px"><input type="checkbox" id="near" ${f.near ? 'checked' : ''}><span style="white-space:nowrap"><b>Vicino a me</b></span></label>
        <select id="radius" style="width:auto"><option value="10">10 km</option><option value="25">25 km</option><option value="50">50 km</option><option value="100">100 km</option><option value="250">250 km</option></select>
        <input type="number" id="min" placeholder="Min km" min="0" value="${esc(f.min)}" style="flex:1 1 84px;min-width:84px">
      </div>
      <button class="btn primary">Cerca</button>
    </form>
    <div class="list" id="res" style="margin-top:14px"><p class="empty">Carico…</p></div>
    <button class="btn block" id="more" hidden style="margin-top:10px">Altri risultati</button>
  </div>${nav('explore')}`;
  $('#sort').value = f.sort; $('#period').value = f.period; $('#radius').value = String(f.radius);
  let pos = null, off = 0;
  const run = async (append) => {
    f.q = $('#q').value.trim(); f.sort = $('#sort').value; f.period = $('#period').value;
    f.near = $('#near').checked; f.radius = +$('#radius').value; f.min = $('#min').value;
    sessionStorage.setItem('piega_explore', JSON.stringify(f));
    if ((f.near || f.sort === 'near') && !pos) {
      try { pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(p => res(p.coords), rej, { timeout: 10000, maximumAge: 600000 })); }
      catch { toast('Posizione non disponibile: cerco senza filtro di distanza.'); }
    }
    if (!append) off = 0;
    const params = {
      q: f.q || null, sort: f.sort, lim: 30, off,
      near_lat: pos ? pos.latitude : null, near_lon: pos ? pos.longitude : null,
      radius_km: f.near && pos ? f.radius : null,
      min_km: f.min ? +f.min : null,
      since: f.period === 'all' ? null : new Date(Date.now() - (+f.period) * 864e5).toISOString(),
    };
    const rows = await api.searchPublic(params);
    const html = rows.map(r => rideItem(r, { showOwner: true }).replace('</div></div><div class="k">', `${r.km_away != null ? ` · a ${fmtInt(r.km_away)} km` : ''}</div></div><div class="k">`)).join('');
    if (append) $('#res').insertAdjacentHTML('beforeend', html);
    else $('#res').innerHTML = html || '<p class="empty">Nessun giro pubblico con questi filtri.</p>';
    $('#more').hidden = rows.length < 30;
    off += rows.length;
  };
  $('#ff').onsubmit = e => { e.preventDefault(); run(false).catch(er => toast(api.errText(er))); };
  $('#sort').onchange = () => run(false); $('#period').onchange = () => run(false);
  $('#more').onclick = () => run(true);
  run(false).catch(er => { $('#res').innerHTML = `<p class="err">${esc(api.errText(er))}</p>`; });
}
