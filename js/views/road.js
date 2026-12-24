// Una strada bella: dov'è, com'è fatta (curve, tornanti, salita), chi ci è passato e che cosa ne pensa,
// e i tre modi di andarci: il navigatore fino all'inizio, la linea sul cruscotto, il link a un amico.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, esc, share, shareFile, fmtInt, fmt1, fmtDate, I, afterPaint, isComputer, waitBox, emptyBox, fmtDay } from '../ui.js';
import { nav, topbar } from '../app.js';
import { makeMap, dotIcon, endIcon } from '../map.js';
import { mapInk } from '../theme.js';
import { lineChart } from '../charts.js';
import { loadRoads, roadLine, roadLines, roadName, roadSub, roadPoints, near } from '../roads.js';
import { terrainFor, TERRAIN_CREDIT } from '../terrain.js';
import { routeGPX } from '../route.js';
import { dist } from '../track.js';
import { roadItem, fillShapes, fillInfo, openNav, follow, leanColor, reviewBox } from './explore.js';
import { $t } from '../i18n.js';

const start = () => { try { return JSON.parse(localStorage.getItem('piega_esplora') || '{}').at || null; } catch { return null; } };

export async function viewRoad(app, { params: [id] }) {
  const { list, byId } = await loadRoads(), r = byId.get(id);
  if (!r) { app.innerHTML = `<div class="page">${topbar($t('Strada'), '#/esplora')}${emptyBox($t('Questa strada non è più nel catalogo.'), `<a class="btn" href="#/esplora">${$t('Cerca una strada')}</a>`)}</div>${me.id ? nav('explore') : ''}`; return; }
  const [info, my] = await Promise.all([api.soon(api.roadInfo(id), null), me.id ? api.soon(api.myRoads(), {}) : {}, roadLine(r)]);
  const at = start(), name = roadName(r), L0 = r.line, far = p => (at ? dist(at.lat, at.lon, p[0], p[1]) : 0);
  let rev = far(L0[L0.length - 1]) < far(L0[0]), dead = false, map = null, chart = null, dot = null, prof = null; const pc = isComputer();
  const mine = my[id], x = info || {};
  const ends = () => (rev ? [r.to, r.from] : [r.from, r.to]);
  const stat = (v, u, l) => `<div class="stat"><b class="cu">${v}${u ? `<small>${u}</small>` : ''}</b><span>${l}</span></div>`;
  app.innerHTML = `<div class="page">
    ${topbar(name, me.id ? '#/esplora' : '#/', { acts: `<button class="btn icon ghost" id="sh" aria-label="${$t('Condividi')}">${I.share}</button>` })}
    ${roadSub(r) ? `<p class="sub">${esc(roadSub(r))}</p>` : ''}
    <div class="roadg"><div class="ra"><div class="map" id="map"></div>
      <div class="dirrow"><span id="dir"></span><button class="btn sm" id="flip">${I.swap} ${$t('Inverti')}</button></div>
      <div class="row two"><button class="btn primary grow" id="nav">${I.pin} ${$t('Portami lì')}</button>${pc ? `<button class="btn grow" id="gpx">${$t('GPX per il navigatore')}</button>` : me.id ? `<button class="btn grow" id="fol">${$t('Seguila sul cruscotto')}</button>` : ''}</div>
    </div>
    <div class="rb stats">${stat(fmt1(r.km), 'km', $t('Lunghezza'))}${stat(fmtInt(r.curves), '', $t('Curve'))}${stat(fmt1(r.curves / r.km), '', $t('Curve al km'))}${stat(fmtInt(r.hair), '', r.hair === 1 ? $t('Tornante') : $t('Tornanti'))}${stat(fmtInt(r.hi), 'm', $t('Quota più alta'))}<div class="stat"><b id="up"></b><span>${$t('Salita')}</span></div></div>
    <div class="rc"><h3>${$t('Profilo')}</h3><div class="chart prof" id="prof">${waitBox($t('Carico il rilievo…'))}</div></div>
    <div class="rd2"><h3>${$t`Com'è`}</h3><div id="rev"></div><h3>${$t('Chi ci è passato')}</h3><div id="who"></div></div></div>
    <h3>${$t('Lì vicino')}</h3><div class="list" id="near"></div>
    <p class="note small">${$t`Tratto scelto da un calcolo sulla forma della strada, non da una guida turistica: curve, lunghezza e salita sono misurate sulla mappa, il fondo lo dicono i piloti. Prima di partire controlla che sia aperta: alcuni passi chiudono d'inverno. Dati © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, quote ${TERRAIN_CREDIT}.`}</p>
    ${me.id ? '' : `<p class="banner info">${$t('Piega misura la piega, le curve e le G dal telefono. <a href="#/accedi">Crea un account</a>')}</p>`}
  </div>${me.id ? nav('explore') : ''}`;

  const drawDir = () => {
    const [a, b] = ends();
    $('#dir').innerHTML = a && b && a !== b ? $t`Da <b>${esc(a)}</b> a <b>${esc(b)}</b>` : `${rev ? $t('Inizio dall\'altro capo') : $t('Inizio da questo capo')}${a ? `, <b>${esc(a)}</b>` : ''}`;
    const up = rev ? r.down : r.up; $('#up').innerHTML = `${fmtInt(up)}<small>m</small>`;
  };
  drawDir();
  $('#flip').onclick = () => { rev = !rev; drawDir(); marks(); drawProf(); };
  $('#sh').onclick = () => share({ title: name, text: $t`${name}: ${fmt1(r.km)} km, ${r.curves} curve`, url: location.origin + location.pathname + '#/strada/' + r.id });
  $('#nav').onclick = () => openNav([roadPoints(r, rev, 0)[0]], $t('Fino all\'inizio della strada'));
  if ($('#gpx')) $('#gpx').onclick = () => shareFile(new Blob([routeGPX(name, rev ? L0.slice().reverse() : L0)], { type: 'application/gpx+xml' }), `${name.toLowerCase().replace(/[^a-z0-9à-ú]+/g, '-').replace(/^-|-$/g, '') || 'strada'}.gpx`);
  if ($('#fol')) $('#fol').onclick = () => follow({ name, kind: 'road', id: r.id, line: rev ? L0.slice().reverse() : L0 });

  reviewBox($('#rev'), r, x);
  $('#who').innerHTML = [mine ? `<p>${$t`<b>Tu</b>, ${mine.n === 1 ? $t('una volta') : mine.n + $t(' volte')} (l'ultima ${fmtDay(mine.last)}): piega tipica <b style="color:${leanColor(mine.lean)}">${fmtInt(mine.lean)}°</b>, massima ${fmtInt(mine.lean_max)}°${mine.score != null ? $t`, voto di guida pulita ${fmt1(mine.score)}` : ''}.`}</p>` : '',
    x.riders ? `<p>${$t`${x.riders === 1 ? $t('Un pilota') : x.riders + $t(' piloti')}, ${x.rides === 1 ? $t('un giro pubblico') : x.rides + $t(' giri pubblici')}: piega tipica ${fmtInt(x.lean)}°${x.score != null ? $t`, voto ${fmt1(x.score)}` : ''}.`}</p>` : '',
    !mine && !x.riders ? `<p class="muted">${$t('Ancora nessuno con Piega.')}${me.id ? $t(' Quando la fai registrando il giro, la riconosco da sola.') : ''}</p>` : ''].join('');
  const around = near(list, r.lat, r.lon, 25, 'best').filter(n => n.r.id !== r.id).slice(0, 4);
  $('#near').innerHTML = around.map(n => roadItem(n.r, { my: my[n.r.id] })).join('') || `<p class="muted small">${$t`Nessun'altra entro 25 km.`}</p>`;

  let mk = null;
  const marks = () => {
    if (!map) return; mk?.remove(); const P = rev ? [L0[L0.length - 1], L0[0]] : [L0[0], L0[L0.length - 1]];
    mk = L.layerGroup([L.marker(P[0], { icon: endIcon(false), interactive: false }), L.marker(P[1], { icon: endIcon(true), interactive: false })]).addTo(map);
  };
  const drawProf = () => {
    if (!prof || dead) return; chart?.destroy(); const X = prof.x, n = X.length, y = rev ? prof.y.slice().reverse() : prof.y, xs = rev ? X.map((_, i) => X[n - 1] - X[n - 1 - i]) : X;
    // la scala parte poco sotto il punto più basso: da zero un passo a 2.000 m sarebbe una riga piatta
    const lo = Math.floor((Math.min(...y) - 20) / 50) * 50;
    chart = lineChart($('#prof'), { x: xs, min: lo, series: [{ y, color: mapInk().line, width: 2 }], yLabel: 'm', onCursor: i => { chart.setCursor(i); const p = prof.at[rev ? n - 1 - i : i]; if (!dot) dot = L.marker(p, { icon: dotIcon('#111214'), interactive: false }).addTo(map); else dot.setLatLng(p); } });
  };
  afterPaint(async () => {
    if (dead) return;
    map = makeMap($('#map')); map.fitBounds(L.latLngBounds(L0), { padding: [26, 26] });
    L.polyline(L0, { color: mapInk().halo, weight: 9, interactive: false }).addTo(map); L.polyline(L0, { color: mine ? leanColor(mine.lean) : mapInk().line, weight: 5, interactive: false }).addTo(map); marks();
    fillShapes($('#near'), around.map(n => n.r), my); fillInfo($('#near'), around.map(n => n.r.id)); await roadLines(around.map(n => n.r));
    const q = await terrainFor(r.box, { z: 12, max: 8 }).catch(() => null);
    if (dead) return;
    if (!q) { $('#prof').innerHTML = emptyBox($t('Il rilievo arriva dalla rete: riprova quando c\'è segnale.')); return; }
    // un punto ogni 40 m, lisciato su circa 200 m (il rilievo non sa di ponti e gallerie)
    const at2 = [], xs = []; let m = 0;
    for (let i = 1; i < L0.length; i++) { const a = L0[i - 1], b = L0[i], d = dist(a[0], a[1], b[0], b[1]), k = Math.max(1, Math.round(d / 40)); for (let j = 0; j < k; j++) { at2.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); xs.push(m + d * j / k); } m += d; }
    at2.push(L0[L0.length - 1]); xs.push(m);
    const z = at2.map(p => q(p[0], p[1]) ?? NaN), y = z.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - 3); j <= Math.min(z.length - 1, i + 3); j++) if (isFinite(z[j])) { s += z[j]; c++; } return c ? s / c : null; });
    prof = { x: xs, y, at: at2 }; $('#prof').innerHTML = ''; drawProf();
  });
  return () => { dead = true; chart?.destroy(); map?.remove(); };
}
