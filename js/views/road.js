// Una strada bella: dov'è, com'è fatta (curve, tornanti, salita), chi ci è passato e che cosa ne pensa,
// e i tre modi di andarci: il navigatore fino all'inizio, la linea sul cruscotto, il link a un amico.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, toast, share, fmtInt, fmt1, fmtDate, I, afterPaint } from '../ui.js';
import { nav, topbar } from '../app.js';
import { makeMap, dotIcon } from '../map.js';
import { lineChart } from '../charts.js';
import { loadRoads, roadLine, roadLines, roadName, roadSub, roadPoints, near } from '../roads.js';
import { terrainFor, TERRAIN_CREDIT } from '../terrain.js';
import { dist } from '../track.js';
import { roadItem, fillShapes, fillInfo, openNav, follow, leanColor, ASPHALT, TRAFFIC } from './explore.js';

const start = () => { try { return JSON.parse(localStorage.getItem('piega_esplora') || '{}').at || null; } catch { return null; } };

export async function viewRoad(app, { params: [id] }) {
  const { list, byId } = await loadRoads(), r = byId.get(id);
  if (!r) { app.innerHTML = `<div class="page">${topbar('Strada', '#/esplora')}<p class="empty">Questa strada non è più nel catalogo.</p></div>${me.id ? nav('explore') : ''}`; return; }
  const [info, my] = await Promise.all([api.roadInfo(id).catch(() => null), me.id ? api.myRoads().catch(() => ({})) : {}, roadLine(r)]);
  const at = start(), name = roadName(r), L0 = r.line, far = p => (at ? dist(at.lat, at.lon, p[0], p[1]) : 0);
  let rev = far(L0[L0.length - 1]) < far(L0[0]), dead = false, map = null, chart = null, dot = null, prof = null;
  const mine = my[id], x = info || {};
  const ends = () => (rev ? [r.to, r.from] : [r.from, r.to]);
  const stat = (v, u, l) => `<div class="stat"><b class="cu">${v}${u ? `<small>${u}</small>` : ''}</b><span>${l}</span></div>`;
  app.innerHTML = `<div class="page">
    <div class="top"><a class="btn icon ghost" href="#/esplora" aria-label="Indietro">${I.back}</a><h1>${esc(name)}</h1><button class="btn icon ghost" id="sh" aria-label="Condividi">${I.share}</button></div>
    ${roadSub(r) ? `<p class="muted small sub">${esc(roadSub(r))}</p>` : ''}
    <div class="rgrid"><div class="rcol1"><div class="map" id="map"></div>
      <div class="dirrow"><span id="dir"></span><button class="btn sm" id="flip">${I.swap} Inverti</button></div>
      <div class="row two-b"><button class="btn primary grow" id="nav">${I.pin} Portami lì</button>${me.id ? '<button class="btn grow" id="fol">Seguila sul cruscotto</button>' : ''}</div>
    </div><div class="rcol2">
      <div class="stats">${stat(fmt1(r.km), 'km', 'Lunghezza')}${stat(fmtInt(r.curves), '', 'Curve')}${stat(fmt1(r.curves / r.km), '', 'Curve al km')}${stat(fmtInt(r.hair), '', r.hair === 1 ? 'Tornante' : 'Tornanti')}${stat(fmtInt(r.hi), 'm', 'Quota più alta')}<div class="stat"><b id="up"></b><span>Salita</span></div></div>
      <h3>Profilo</h3><div class="chart prof" id="prof"><p class="empty">Carico il rilievo…</p></div>
      <h3>Com'è</h3><div id="rev"></div>
      <h3>Chi ci è passato</h3><div id="who"></div>
    </div></div>
    <h3>Lì vicino</h3><div class="list" id="near"></div>
    <p class="small muted" style="margin-top:16px">Tratto scelto da un calcolo sulla forma della strada, non da una guida turistica: curve, lunghezza e salita sono misurate sulla mappa, il fondo lo dicono i piloti. Prima di partire controlla che sia aperta: alcuni passi chiudono d'inverno. Dati © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, quote ${TERRAIN_CREDIT}.</p>
    ${me.id ? '' : '<p class="banner info" style="margin-top:16px">Piega misura la piega, le curve e le G dal telefono. <a href="#/accedi">Crea un account</a></p>'}
  </div>${me.id ? nav('explore') : ''}`;

  const drawDir = () => {
    const [a, b] = ends();
    $('#dir').innerHTML = a && b && a !== b ? `Da <b>${esc(a)}</b> a <b>${esc(b)}</b>` : `Inizio ${rev ? 'dall\'altro capo' : 'da questo capo'}${a ? `, <b>${esc(a)}</b>` : ''}`;
    const up = rev ? r.down : r.up; $('#up').innerHTML = `${fmtInt(up)}<small>m</small>`;
  };
  drawDir();
  $('#flip').onclick = () => { rev = !rev; drawDir(); marks(); drawProf(); };
  $('#sh').onclick = () => share({ title: name, text: `${name}: ${fmt1(r.km)} km, ${r.curves} curve`, url: location.origin + location.pathname + '#/strada/' + r.id });
  $('#nav').onclick = () => openNav([roadPoints(r, rev, 0)[0]], 'Fino all\'inizio della strada');
  if ($('#fol')) $('#fol').onclick = () => follow({ name, kind: 'road', id: r.id, line: rev ? L0.slice().reverse() : L0 });

  // giudizio: due domande, tre risposte, un tocco
  const drawRev = () => {
    const q = (k, t, opts, all) => `<div class="ask"><span>${t}${all ? ` <span class="muted small">Per i piloti: ${all}</span>` : ''}</span>${me.id ? `<div class="chips" role="group" aria-label="${t}">${opts.map((o, i) => `<button class="chip${x['my_' + k] === i + 1 ? ' on' : ''}" aria-pressed="${x['my_' + k] === i + 1}" data-k="${k}" data-v="${i + 1}">${o}</button>`).join('')}</div>` : ''}</div>`;
    $('#rev').innerHTML = q('asphalt', 'Asfalto', ['Rovinato', 'Così così', 'Buono'], x.asphalt ? ASPHALT[Math.round(x.asphalt)] : '') + q('traffic', 'Traffico', ['Tanto', 'Un po\'', 'Poco'], x.traffic ? TRAFFIC[Math.round(x.traffic)] : '')
      + `<p class="small muted">${x.reviews ? `${x.reviews === 1 ? 'Un giudizio' : x.reviews + ' giudizi'} finora.` : me.id ? 'Nessun giudizio ancora. Se la conosci, basta un tocco.' : 'Nessun giudizio ancora.'}</p>`;
    $$('#rev [data-k]').forEach(b => b.onclick = async () => {
      const k = b.dataset.k, v = +b.dataset.v, was = x['my_' + k];
      x['my_' + k] = v; drawRev();
      try { await api.reviewRoad({ ...r, name }, { [k]: v }); toast('Salvato'); const n = await api.roadInfo(r.id); if (!dead && n) { Object.assign(x, n); drawRev(); } }
      catch (e) { x['my_' + k] = was; drawRev(); toast(api.errText(e)); }
    });
  };
  drawRev();
  $('#who').innerHTML = [mine ? `<p><b>Tu</b>, ${mine.n === 1 ? 'una volta' : mine.n + ' volte'} (l'ultima ${fmtDate(mine.last, false).toLowerCase()}): piega tipica <b style="color:${leanColor(mine.lean)}">${fmtInt(mine.lean)}°</b>, massima ${fmtInt(mine.lean_max)}°${mine.score != null ? `, voto di guida pulita ${fmt1(mine.score)}` : ''}.</p>` : '',
    x.riders ? `<p>${x.riders === 1 ? 'Un pilota' : x.riders + ' piloti'}, ${x.rides === 1 ? 'un giro pubblico' : x.rides + ' giri pubblici'}: piega tipica ${fmtInt(x.lean)}°${x.score != null ? `, voto ${fmt1(x.score)}` : ''}.</p>` : '',
    !mine && !x.riders ? `<p class="muted">Ancora nessuno con Piega.${me.id ? ' Quando la fai registrando il giro, la riconosco da sola.' : ''}</p>` : ''].join('');
  const around = near(list, r.lat, r.lon, 25, 'best').filter(n => n.r.id !== r.id).slice(0, 4);
  $('#near').innerHTML = around.map(n => roadItem(n.r, { my: my[n.r.id] })).join('') || '<p class="muted small">Nessun\'altra entro 25 km.</p>';

  let mk = null;
  const marks = () => {
    if (!map) return; mk?.remove(); const P = rev ? [L0[L0.length - 1], L0[0]] : [L0[0], L0[L0.length - 1]];
    mk = L.layerGroup([L.marker(P[0], { icon: dotIcon('#6fe0a0'), interactive: false }), L.marker(P[1], { icon: dotIcon('#ff6b6b'), interactive: false })]).addTo(map);
  };
  const drawProf = () => {
    if (!prof || dead) return; chart?.destroy(); const X = prof.x, n = X.length, y = rev ? prof.y.slice().reverse() : prof.y, xs = rev ? X.map((_, i) => X[n - 1] - X[n - 1 - i]) : X;
    // la scala parte poco sotto il punto più basso: da zero un passo a 2.000 m sarebbe una riga piatta
    const lo = Math.floor((Math.min(...y) - 20) / 50) * 50;
    chart = lineChart($('#prof'), { x: xs, min: lo, series: [{ y, color: '#111214', width: 2 }], yLabel: 'm', onCursor: i => { chart.setCursor(i); const p = prof.at[rev ? n - 1 - i : i]; if (!dot) dot = L.marker(p, { icon: dotIcon('#111214'), interactive: false }).addTo(map); else dot.setLatLng(p); } });
  };
  afterPaint(async () => {
    if (dead) return;
    map = makeMap($('#map')); map.fitBounds(L.latLngBounds(L0), { padding: [26, 26] });
    L.polyline(L0, { color: '#fff', weight: 9, interactive: false }).addTo(map); L.polyline(L0, { color: mine ? leanColor(mine.lean) : '#111214', weight: 5, interactive: false }).addTo(map); marks();
    fillShapes($('#near'), around.map(n => n.r), my); fillInfo($('#near'), around.map(n => n.r.id)); await roadLines(around.map(n => n.r));
    const q = await terrainFor(r.box, { z: 12, max: 8 }).catch(() => null);
    if (dead) return;
    if (!q) { $('#prof').innerHTML = '<p class="empty">Rilievo non disponibile senza rete.</p>'; return; }
    // un punto ogni 40 m, lisciato su circa 200 m (il rilievo non sa di ponti e gallerie)
    const at2 = [], xs = []; let m = 0;
    for (let i = 1; i < L0.length; i++) { const a = L0[i - 1], b = L0[i], d = dist(a[0], a[1], b[0], b[1]), k = Math.max(1, Math.round(d / 40)); for (let j = 0; j < k; j++) { at2.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); xs.push(m + d * j / k); } m += d; }
    at2.push(L0[L0.length - 1]); xs.push(m);
    const z = at2.map(p => q(p[0], p[1]) ?? NaN), y = z.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - 3); j <= Math.min(z.length - 1, i + 3); j++) if (isFinite(z[j])) { s += z[j]; c++; } return c ? s / c : null; });
    prof = { x: xs, y, at: at2 }; $('#prof').innerHTML = ''; drawProf();
  });
  return () => { dead = true; chart?.destroy(); map?.remove(); };
}
