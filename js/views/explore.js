// Esplora: le strade belle attorno a un punto, il giro ad anello che le mette in fila, i giri pubblici
// degli altri. Una mappa sola in alto e una partenza sola («Da dove parti») per tutte e tre le schede.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, shareFile, sheet, segNav, fmtInt, fmt1, I, shape, afterPaint, isComputer, emptyBox, waitBox, fmtUp, curvesText } from '../ui.js';
import { nav, topbar, remember, recall } from '../app.js';
import { makeMap, colorAt, dotIcon, legendControl, GRADIENT } from '../map.js';
import { mapInk } from '../theme.js';
import { loadRoads, roadLines, roadName, roadSub, inBox, near, loops, linkLoop, loopLine, loopPoints, NAVS } from '../roads.js';
import { loadTile, TILE_CREDIT } from '../mvt.js';
import { readSketch } from '../sketch.js';
import { setRoute, routeGPX } from '../route.js';
import { loadPlaces, placeAt, suggest } from '../places.js';
import { rideItem } from './rides.js';
import { $t } from '../i18n.js';

export const LEAN_MAX = 45;                    // piega che vale «tutto rosso» sulle mappe delle strade fatte
export const leanColor = l => colorAt(Math.abs(l) / LEAN_MAX);
const KEY = 'piega_esplora', INK = 'var(--text)';      // nelle liste; sulla mappa mapInk()
const load = () => { try { return { at: null, km: 60, sort: 'best', loop: 160, q: '', rsort: 'recent', period: 'all', ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { at: null, km: 60, sort: 'best', loop: 160, q: '', rsort: 'recent', period: 'all' }; } };
const save = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };

// ------------------------------------------------------------------ pezzi in comune
// Da dove si parte: il posto scelto l'ultima volta, altrimenti dove è cominciato l'ultimo giro
export const homeBase = (rides, S = load()) => { const r = rides.find(x => x.start_lat != null); return S.at || (r ? { lat: r.start_lat, lon: r.start_lon, ...(r.place ? { name: r.place.split(',')[0] } : { k: 'last' }) } : null); };
// Un punto senza un nome suo: dove si è, un punto della mappa, la partenza dell'ultimo giro. Si salva che cos'è (k), il nome segue la lingua.
// Accanto, come si dice in una frase. I nomi scritti per intero sono quelli salvati prima della v46.
const SPOT = { me: [$t('Dove sono adesso'), $t('da dove sei')], map: [$t('Zona sulla mappa'), $t('da questo punto')], last: [$t('l\'ultimo giro'), $t('dall\'ultimo giro')] }, WAS = { 'Dove sono adesso': 'me', 'Zona sulla mappa': 'map' };
const spot = at => SPOT[at?.k || WAS[at?.name]], placeName = at => spot(at)?.[0] || at?.name || '', fromText = at => spot(at)?.[1] || $t`da ${at.name}`;
export const facts = r => [`${fmtUp(r.km, 1)} km`, r.hair ? `${r.hair === 1 ? $t('1 tornante') : $t`${r.hair} tornanti`}` : '', r.hi >= 300 ? $t`fino a ${fmtInt(r.hi)} m` : ''].filter(Boolean).map(t => t.replace(/ /g, '\u00a0')).join(' · ');      // numero e unità non si separano a fine riga
export function roadItem(r, { d = null, my = null } = {}) {
  const sub = roadSub(r);
  return `<a class="item rd" href="#/strada/${r.id}"><span class="shp" data-shp="${r.id}">${shape(r.line, { color: my ? leanColor(my.lean) : INK })}</span>
    <div class="grow"><div class="t">${esc(roadName(r))}</div>${sub || d != null ? `<div class="s wrap">${[d != null ? (d < 1 ? $t('a meno di 1 km') : $t`a ${fmtInt(d)} km`) : '', esc(sub)].filter(Boolean).join(' · ')}</div>` : ''}<div class="s wrap">${facts(r)}</div>
    <div class="s mine" data-info="${r.id}">${my ? myText(my) : ''}</div></div>
    <div class="k"><b>${fmtInt(r.curves)}</b><span>${$t('curve')}</span></div></a>`;
}
const myText = m => $t`<b>Fatta ${m.n === 1 ? $t('una volta') : m.n + $t(' volte')}</b>, piega ${fmtInt(m.lean)}°${m.score != null ? $t`, voto ${fmt1(m.score)}` : ''}`;
export const ASPHALT = ['', $t('rovinato'), $t('così così'), $t('buono')], TRAFFIC = ['', $t('tanto traffico'), $t('un po\' di traffico'), $t('poco traffico')];
// Sotto ogni strada, appena arriva dal server: i giudizi dei piloti e chi ci è passato
export async function fillInfo(root, ids) {
  if (!me.id || !ids.length) return;
  const rows = await api.roadsInfo(ids).catch(() => []);
  for (const x of rows) {
    const el = root.querySelector(`[data-info="${x.road_id}"]`); if (!el) continue;
    const t = [el.innerHTML, x.asphalt ? $t`asfalto ${ASPHALT[Math.round(x.asphalt)]}` : '', x.traffic ? TRAFFIC[Math.round(x.traffic)] : '', !x.my_rides && x.riders ? $t`${x.riders === 1 ? $t('un pilota') : x.riders + $t(' piloti')}, piega ${fmtInt(x.lean)}°` : ''].filter(Boolean);
    el.innerHTML = t.join(' · ');
  }
}
// Le forme delle strade nell'elenco: le linee arrivano dopo l'indice
export async function fillShapes(root, list, my = {}) {
  await roadLines(list);
  for (const r of list) { const el = root.querySelector(`[data-shp="${r.id}"]`); if (el && r.line) el.innerHTML = shape(r.line, { color: my[r.id] ? leanColor(my[r.id].lean) : INK }); }
}
// Giudizio di una strada: due domande, tre risposte, un tocco. x: riga di roads_info (si aggiorna qui).
// quiet: solo le domande, senza il conto dei giudizi; onAll: chiamata quando ha risposto a tutte e due.
const ASKS = [['asphalt', $t('Asfalto'), [$t('Rovinato'), $t('Così così'), $t('Buono')], ASPHALT], ['traffic', $t('Traffico'), [$t('Tanto'), $t('Un po\''), $t('Poco')], TRAFFIC]];
export function reviewBox(el, r, x, { quiet = false, onAll } = {}) {
  const draw = () => {
    el.innerHTML = ASKS.map(([k, t, opts, words]) => { const mine = x['my_' + k], all = x[k] && !quiet ? words[Math.round(x[k])] : ''; return `<div class="ask"><span>${t}${all ? ` <span class="muted small">${$t`Per i piloti: ${all}`}</span>` : ''}</span>${me.id ? `<div class="chips" role="group" aria-label="${t}">${opts.map((o, i) => `<button class="chip${mine === i + 1 ? ' on' : ''}" aria-pressed="${mine === i + 1}" data-k="${k}" data-v="${i + 1}">${o}</button>`).join('')}</div>` : ''}</div>`; }).join('')
      + (quiet ? '' : `<p class="small muted">${x.reviews ? $t`${x.reviews === 1 ? $t('Un giudizio') : x.reviews + $t(' giudizi')} finora.` : me.id ? $t('Nessun giudizio ancora. Se la conosci, basta un tocco.') : $t('Nessun giudizio ancora.')}</p>`);
    el.querySelectorAll('[data-k]').forEach(b => b.onclick = async () => {
      const k = b.dataset.k, v = +b.dataset.v, was = x['my_' + k];
      if (was === v) return;
      x['my_' + k] = v; draw(); el.querySelector(`[data-k=${k}][data-v="${v}"]`).focus({ preventScroll: true });
      try {
        await api.reviewRoad({ ...r, name: roadName(r) }, { [k]: v });
        if (x.my_asphalt && x.my_traffic && onAll) return onAll();
        toast($t('Salvato')); if (quiet) return;
        const n = await api.roadInfo(r.id).catch(() => null); if (n && el.isConnected) { Object.assign(x, n); draw(); }
      } catch (e) { x['my_' + k] = was; if (el.isConnected) draw(); toast(api.errText(e)); }
    });
  };
  draw();
}
// Il navigatore lo sceglie chi guida: l'ultimo usato è il primo. Sono collegamenti veri, si aprono con un tocco.
export function openNav(points, title, note = '') {
  const last = localStorage.getItem('piega_nav'), keys = Object.keys(NAVS).sort((a, b) => (b === last) - (a === last));
  sheet(`<h2>${esc(title)}</h2>${note ? `<p class="muted">${esc(note)}</p>` : ''}<div class="stack">${keys.map((k, i) => `<a class="btn ${i ? '' : 'primary'}" data-nav="${k}" target="_blank" rel="noopener" href="${esc(NAVS[k].url(NAVS[k].only1 ? points.slice(0, 1) : points))}">${NAVS[k].name}${NAVS[k].only1 && points.length > 1 ? ' ' + $t('(solo fino alla prima strada)') : ''}</a>`).join('')}</div>`,
    (el, close) => el.querySelectorAll('[data-nav]').forEach(a => a.onclick = () => { localStorage.setItem('piega_nav', a.dataset.nav); setTimeout(close, 300); }));
}
export async function follow(route) {
  await setRoute(route);
  go('#/registra');
}

// Strade sulla mappa: punti da lontano, linee da vicino (si scaricano solo quelle in vista). Nere, più
// spesse quelle più belle; a colori quelle già fatte, con la piega tipica.
export function roadsLayer(map, list, { my = {}, onPick, dim = null } = {}) {
  const layer = L.layerGroup().addTo(map), halo = L.layerGroup().addTo(map), shown = new Map();
  let kind = '', turn = 0, sel = null, dead = false;
  const { line: INKM, halo: HALO } = mapInk(), col = r => (my[r.id] ? leanColor(my[r.id].lean) : INKM);
  async function update() {
    const z = map.getZoom(), b = map.getBounds().pad(0.15), box = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()], t = ++turn;
    const lines = z >= 8, want = inBox(list, box).slice(0, lines ? 420 : z < 6.5 ? 420 : 800);
    if (lines) await roadLines(want);
    if (dead || t !== turn) return;
    const k = lines ? 'l' : 'p', ids = new Set(want.map(r => r.id));
    if (k !== kind) { layer.clearLayers(); shown.clear(); kind = k; }
    for (const [id, l] of shown) if (!ids.has(id)) { layer.removeLayer(l); shown.delete(id); }
    // le più belle sopra le altre
    for (let i = want.length - 1; i >= 0; i--) {
      const r = want[i]; if (shown.has(r.id) || (lines && !r.line?.length)) continue;
      const off = dim && dim(r), l = lines ? L.polyline(r.line, { color: col(r), weight: 2 + Math.max(0, r.pts - 30) / 26 + (my[r.id] ? 1 : 0), opacity: off ? 0.28 : my[r.id] ? 1 : 0.72, lineJoin: 'round' })
        : L.circleMarker([r.lat, r.lon], { radius: 1.6 + r.pts / 40, stroke: false, fillColor: col(r), fillOpacity: off ? 0.2 : 0.62 });
      l.on('click', e => { L.DomEvent.stopPropagation(e); onPick?.(r); });
      l.addTo(layer); shown.set(r.id, l);
    }
  }
  map.on('moveend', update); update();
  return {
    update,
    restyle() { layer.clearLayers(); shown.clear(); update(); },
    async select(r) {
      sel = r; halo.clearLayers(); if (!r) return;
      await roadLines([r]); if (dead || sel !== r || !r.line?.length) return;
      L.polyline(r.line, { color: HALO, weight: 12, opacity: 0.95, interactive: false }).addTo(halo); L.polyline(r.line, { color: col(r), weight: 6, interactive: false }).addTo(halo);
      for (const p of [r.line[0], r.line[r.line.length - 1]]) L.circleMarker(p, { radius: 5, color: INKM, weight: 2, fillColor: HALO, fillOpacity: 1, interactive: false }).addTo(halo);
    },
    remove() { dead = true; map.off('moveend', update); layer.remove(); halo.remove(); },
  };
}

// Campo «Da dove»: suggerimenti mentre si scrive (paesi, e passi che portano dritti alla loro strada).
// Con la tastiera: frecce, Invio, Esc. Se il nome non è fra i luoghi salvati, a Invio lo cerca Nominatim.
function placeField(form, { roads, near, onPlace, onRoad }) {
  const inp = form.querySelector('input'), box = form.querySelector('.sugg'); let items = [], on = -1, n = 0;
  const close = () => { box.hidden = true; on = -1; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); };
  const pick = it => { close(); inp.blur(); if (it.r) onRoad(it.r); else onPlace(it.p); };
  const mark = () => { box.querySelectorAll('[role=option]').forEach((b, i) => b.setAttribute('aria-selected', i === on)); if (on >= 0) inp.setAttribute('aria-activedescendant', 'sg' + on); };
  const draw = () => {
    box.innerHTML = items.map((it, i) => `<div role="option" id="sg${i}" aria-selected="false" class="sg" data-i="${i}">${it.r ? shape(it.r.line, { size: 28, w: 2 }) : I.pin}<span class="grow"><b>${esc(it.r ? roadName(it.r) : it.p.name)}</b><span class="small muted">${esc(it.r ? [roadSub(it.r), curvesText(it.r.curves)].filter(Boolean).join(' · ') : it.p.sub || '')}</span></span></div>`).join('');
    box.hidden = !items.length; inp.setAttribute('aria-expanded', String(!!items.length)); on = -1;
    box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => pick(items[+b.dataset.i]));
  };
  inp.oninput = async () => {
    const k = ++n, got = await suggest(inp.value, roads, near()).catch(() => null); if (!got || k !== n) return;
    await Promise.race([roadLines(got.filter(i => i.r).map(i => i.r)), new Promise(f => setTimeout(f, 250))]);
    if (k === n) { items = got; draw(); }
  };
  inp.onkeydown = e => {
    if (e.key === 'Escape') { n++; close(); }
    if (box.hidden || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; mark();
  };
  box.onmousedown = e => e.preventDefault();             // il tocco su un suggerimento non chiude l'elenco
  inp.onfocus = () => { inp.select(); loadPlaces().catch(() => {}); };
  inp.onblur = () => setTimeout(close, 150);
  form.onsubmit = async e => {
    e.preventDefault(); const q = inp.value.trim(); if (!q) return; const chosen = on; n++;
    if (chosen >= 0) return pick(items[chosen]);
    try {
      const first = (await suggest(q, roads, near()).catch(() => []))[0]; if (first) return pick(first);
      const got = await api.findPlace(q); if (!got.length) return toast($t('Nessun posto con questo nome.'));
      close(); inp.blur(); if (got.length === 1) return onPlace(got[0]);
      sheet(`<h2>${$t('Quale?')}</h2><div class="list one">${got.map((g, i) => `<button class="item" data-i="${i}"><div class="grow"><div class="t">${esc(g.name)}</div><div class="s">${esc(g.sub)}</div></div></button>`).join('')}</div>`,
        (el, done) => el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { done(); onPlace(got[+b.dataset.i]); }));
    } catch (er) { toast(/fetch|network|load failed/i.test(er.message) ? $t('Senza rete trovo solo città, paesi e passi.') : api.errText(er)); }
  };
}

// ------------------------------------------------------------------ la pagina
const TABS = [['strade', $t('Strade belle'), '#/esplora'], ['anello', $t('Giro ad anello'), '#/esplora/anello'], ['giri', $t('Giri dei piloti'), '#/esplora/giri']];
export async function viewExplore(app, { params: [tab0] }) {
  const tab = TABS.some(t => t[0] === tab0) ? tab0 : 'strade', S = load();
  const [{ list }, rides, my] = await Promise.all([loadRoads(), api.soon(api.myRides(), []), api.soon(api.myRoads(), {})]);
  // senza una partenza scelta si parte da dove è cominciato l'ultimo giro: nessuna richiesta di posizione all'apertura
  let at = homeBase(rides, S);
  let dead = false, map = null, layer = null, over = null, atMk = null, seq = 0;
  app.innerHTML = `<div class="page">${topbar($t('Esplora'), '', { tabs: segNav($t('Esplora'), tab, TABS) })}
    <div class="xgrid">
      <form id="from" class="from" role="search"><label for="place">${$t('Da dove')}</label><input type="search" id="place" autocomplete="off" enterkeyhint="search" placeholder="${$t('Paese, città o passo')}" value="${esc(placeName(at))}" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="sugg"><button type="button" class="btn icon" id="here" aria-label="${$t('Usa la mia posizione')}">${I.target}</button><div class="sugg" id="sugg" role="listbox" hidden></div></form>
      <div class="xmap"><div class="map" id="map"></div><button class="btn sm primary" id="hereMap" hidden>${$t('Cerca in questa zona')}</button><div id="pick" class="mcard" hidden></div></div>
      <div class="xctl" id="ctl"></div>
      <div class="xlist" id="res" aria-live="polite"></div>
    </div>
  </div>${nav('explore')}`;

  // ricerca cambiata: l'elenco si riapre dal principio, e dei giri ad anello si guarda il primo
  const anew = () => { save(S); remember('n', shownN = 12); remember('loop', 0); };
  const setAt = p => { at = S.at = p; anew(); $('#place').value = placeName(p); $('#hereMap').hidden = true; run(); };
  placeField($('#from'), { roads: list, near: () => at, onPlace: p => setAt({ lat: p.lat, lon: p.lon, name: p.name }), onRoad: r => go('#/strada/' + r.id) });
  $('#here').onclick = async () => {
    const b = $('#here'); b.disabled = true;
    try {
      const p = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(x => res(x.coords), rej, { timeout: 12000, maximumAge: 300000 }));
      const name = await placeAt(p.latitude, p.longitude).catch(() => null);
      if (!dead) setAt({ lat: p.latitude, lon: p.longitude, ...(name ? { name } : { k: 'me' }) });
    } catch { toast($t('Posizione non disponibile: scrivi un paese.')); }
    b.disabled = false;
  };

  const pickCard = r => {
    const el = $('#pick'); if (!r) { el.hidden = true; layer?.select?.(null); return; }
    el.hidden = false; el.innerHTML = roadItem(r, { my: my[r.id] }) + `<button class="btn icon ghost" aria-label="${$t('Chiudi')}">${I.close}</button>`;
    el.querySelector('button').onclick = () => pickCard(null);
    layer.select(r); fillShapes(el, [r], my); fillInfo(el, [r.id]);
  };
  // mappa e punto di partenza
  const drawMap = () => {
    map = makeMap($('#map'), { renderer: L.canvas({ tolerance: 12, padding: 0.3 }) });
    if (at) map.setView([at.lat, at.lon], 9); else map.fitBounds([[36.7, 6.8], [46.9, 18.4]]);
    map.on('click', () => pickCard(null));
    // mappa spostata lontano dalla partenza: si può ripartire da lì
    map.on('dragend', () => { const c = map.getCenter(); $('#hereMap').hidden = !(at ? L.latLng(at.lat, at.lon).distanceTo(c) > S.km * 450 : map.getZoom() >= 7); });
    $('#hereMap').onclick = async () => { const c = map.getCenter(), name = await placeAt(c.lat, c.lng).catch(() => null); setAt({ lat: c.lat, lon: c.lng, ...(name ? { name } : { k: 'map' }) }); };
  };
  const markAt = km => {
    atMk?.remove(); atMk = null; if (!at) return;
    atMk = L.layerGroup().addTo(map);
    if (km) L.circle([at.lat, at.lon], { radius: km * 1000, color: mapInk().line, weight: 1.2, opacity: 0.5, fill: false, dashArray: '3 6', interactive: false }).addTo(atMk);
    L.marker([at.lat, at.lon], { icon: dotIcon('#111214'), interactive: false, zIndexOffset: 500 }).addTo(atMk);
  };
  const chips = (name, vals, cur, fmt) => `<div class="chips" role="group" aria-label="${name}">${vals.map(v => `<button class="chip${v === cur ? ' on' : ''}" aria-pressed="${v === cur}" data-v="${v}">${fmt(v)}</button>`).join('')}</div>`;

  // ---------------------------------------------------------------- strade belle
  let shownN = recall('n', 12);
  function strade() {
    if (!layer) {
      layer = roadsLayer(map, list, { my, onPick: pickCard });
      const leg = legendControl(map), some = Object.keys(my).length;
      leg.set(`<span class="thick"><i></i><i></i><i></i> ${$t('più spessa, più bella')}</span>${some ? `<b class="sep">${$t('Già fatte: piega tipica')}</b><i class="grad" style="background:${GRADIENT}"></i><span class="ends"><span>0°</span><span>${LEAN_MAX}°</span></span>` : ''}`);
    }
    $('#ctl').innerHTML = `${at ? chips($t('Quanto lontano'), [30, 60, 100, 150], S.km, v => v + ' km') : ''}`;
    $$('#ctl .chip').forEach(b => b.onclick = () => { S.km = +b.dataset.v; anew(); strade(); });
    if (at) { markAt(S.km); map.fitBounds(L.latLng(at.lat, at.lon).toBounds(S.km * 1700), { animate: false }); }
    listRoads();
  }
  function listRoads() {
    const all = at ? near(list, at.lat, at.lon, S.km, S.sort) : list.slice(0, 60).map(r => ({ r, d: null })), some = all.slice(0, shownN);
    $('#res').innerHTML = `<div class="xh"><p class="small muted">${!at ? $t('Le più belle d\'Italia. Scrivi da dove parti, o tocca una strada sulla mappa.') : all.length ? `${all.length === 1 ? $t`<b>Una strada</b> entro ${S.km} km ${esc(from())}, in linea d'aria` : $t`<b>${all.length} strade</b> entro ${S.km} km ${esc(from())}, in linea d'aria`}` : ''}</p>${at && all.length > 1 ? `<select id="sort" aria-label="${$t('Ordine')}"><option value="best">${$t('Più belle')}</option><option value="curves">${$t('Più curve al km')}</option><option value="near">${$t('Più vicine')}</option></select>` : ''}</div>
      ${all.length ? `<div class="list">${some.map(x => roadItem(x.r, { d: x.d, my: my[x.r.id] })).join('')}</div>` : emptyBox($t`Nessuna strada con abbastanza curve entro ${S.km} km. Allarga la distanza.`)}
      ${all.length > shownN ? `<button class="btn block" id="more">${$t('Mostrane altre')}</button>` : ''}
      <p class="note small">${$t`Tratti scelti da un calcolo sulla forma delle strade: tante curve buone, fuori dagli abitati, asfaltate. Com'è il fondo lo dicono i piloti. Dati © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>.`}</p>`;
    if ($('#sort')) { $('#sort').value = S.sort; $('#sort').onchange = e => { S.sort = e.target.value; anew(); listRoads(); }; }
    if ($('#more')) $('#more').onclick = () => { remember('n', shownN += 24); listRoads(); };
    fillShapes($('#res'), some.map(x => x.r), my); fillInfo($('#res'), some.map(x => x.r.id));
  }
  const from = () => fromText(at);

  // ---------------------------------------------------------------- giro ad anello
  async function anello() {
    const n = ++seq;
    if (!over) over = L.layerGroup().addTo(map);
    over.clearLayers(); markAt(0);
    $('#ctl').innerHTML = chips($t('Quanto lungo'), [80, 120, 160, 220, 300], S.loop, v => v + ' km');
    $$('#ctl .chip').forEach(b => b.onclick = () => { S.loop = +b.dataset.v; anew(); anello(); });
    if (!at) { $('#res').innerHTML = emptyBox($t('Scrivi da dove parti, o usa la tua posizione: ti preparo tre giri che partono e tornano lì, passando dalle strade più belle.')); return; }
    $('#res').innerHTML = waitBox($t('Cerco le strade…'));
    const home = [at.lat, at.lon], P = await loops(list, at.lat, at.lon, S.loop, { max: 4 });
    if (dead || n !== seq) return;
    if (!P.length) { $('#res').innerHTML = emptyBox($t`Con ${S.loop} km da qui non si arriva a una strada bella e ritorno. Prova un giro più lungo.`); return; }
    let sel = Math.min(recall('loop', 0), P.length - 1), touched = false; map.once('dragstart', () => { touched = true; });
    const title = l => { const s = [...l.stops].sort((a, b) => b.r.pts * b.r.km - a.r.pts * a.r.km); return s.length === 1 ? roadName(s[0].r) : s.length === 2 ? $t`${roadName(s[0].r)} e ${roadName(s[1].r)}` : s.length === 3 ? $t`${roadName(s[0].r)} e altre due` : $t`${roadName(s[0].r)} e altre tre`; };
    const hrs = h => { const m = Math.round(h * 60 / 10) * 10; return `${Math.floor(m / 60)}\u00a0h${m % 60 ? '\u00a0' + m % 60 : ''}`; };
    const draw = () => {
      if (dead || n !== seq) return;
      $('#res').innerHTML = `<p class="small muted">${$t`Partono ${esc(from())} e ci tornano.`}${P.every(l => l.legs) ? '' : $t(' Sto calcolando le strade di collegamento…')}</p>` + P.map((l, i) => `<section class="loop${i === sel ? ' on' : ''}">
        <button class="lhead" data-l="${i}" aria-expanded="${i === sel}">${shape(loopLine(l), { color: INK })}<span class="grow"><b class="t">${esc(title(l))}</b><span class="s">${$t`${l.good} km di strade belle, ${l.curves} curve${l.hours ? ` ${$t`· circa ${hrs(l.hours)} di guida`}` : ''}`}</span></span><span class="k"><b>${l.km}</b><span>km</span></span></button>
        ${i !== sel ? '' : `<ol class="stops">${l.stops.map(s => `<li><a href="#/strada/${s.r.id}"><b>${esc(roadName(s.r))}</b><span class="small muted">${$t`${fmtUp(s.r.km, 1)} km · ${s.r.curves} curve`}</span></a></li>`).join('')}</ol>
        <button class="btn primary block" data-go>${I.pin} ${$t('Portami col navigatore')}</button>
        <div class="row two">${isComputer() ? '' : `<button class="btn grow" data-fol ${l.legs ? '' : 'disabled'}>${$t('Seguilo sul cruscotto')}</button>`}<button class="btn ${isComputer() ? 'grow' : ''}" data-gpx aria-label="${$t('GPX per il navigatore della moto')}" ${l.legs ? '' : 'disabled'}>${isComputer() ? $t('GPX per il navigatore') : 'GPX'}</button></div>
        ${l.legs && !l.exact ? `<p class="small muted">${$t`Un collegamento è in linea d'aria (tratteggiato): lì la strada la sceglie il navigatore.`}</p>` : ''}`}</section>`).join('')
        + `<p class="note small">${$t`Collegamenti senza autostrade, calcolati sul telefono. Tempo di guida stimato, soste escluse. Strade: ${TILE_CREDIT}.`}</p>`;
      $$('#res [data-l]').forEach(b => b.onclick = () => { remember('loop', sel = +b.dataset.l); draw(); show(true); });
      const l = P[sel], q = s => $('#res').querySelector(s);
      if (q('[data-go]')) q('[data-go]').onclick = () => openNav(loopPoints(l, home), $t('Apri il giro con'), $t('Il navigatore riceve l\'ingresso e l\'uscita di ogni strada bella. Fra una e l\'altra può scegliere un\'altra via: impostalo per evitare le autostrade.'));
      if (q('[data-fol]')) q('[data-fol]').onclick = () => follow({ name: title(l), kind: 'loop', line: loopLine(l) });
      if (q('[data-gpx]')) q('[data-gpx]').onclick = () => shareFile(new Blob([routeGPX(title(l), loopLine(l), l.stops.map(s => ({ at: s.rev ? s.r.line[s.r.line.length - 1] : s.r.line[0], name: roadName(s.r) })))], { type: 'application/gpx+xml' }), 'giro-ad-anello.gpx');
    };
    const show = fit => {
      if (dead || n !== seq) return;
      over.clearLayers(); const l = P[sel];
      const link = (line, est) => L.polyline(line, { color: '#6b6e76', weight: 3, opacity: 0.9, interactive: false, ...(est ? { dashArray: '2 8' } : {}) }).addTo(over);
      if (l.legs) l.legs.filter(g => g.road == null).forEach(g => link(g.line, g.est));
      else { let p = home; for (const s of l.stops) { const q = s.rev ? s.r.line.slice().reverse() : s.r.line; link([p, q[0]], true); p = q[q.length - 1]; } link([p, home], true); }
      l.stops.forEach((s, i) => {
        L.polyline(s.r.line, { color: mapInk().halo, weight: 10, interactive: false }).addTo(over); L.polyline(s.r.line, { color: mapInk().line, weight: 5.5 }).on('click', () => go('#/strada/' + s.r.id)).addTo(over);
        const c = s.r.line[s.r.line.length >> 1]; L.marker(c, { interactive: false, icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: `<span class="nstop">${i + 1}</span>` }) }).addTo(over);
      });
      if (fit) map.fitBounds(L.latLngBounds(loopLine(l)).pad(0.06), { animate: false });
    };
    draw(); show(true);
    // i collegamenti veri, un giro per volta; poi restano i tre più vicini alla lunghezza chiesta
    for (const l of [...P]) {
      try { await linkLoop(l, home, (z, x, y) => loadTile(z, x, y, ['transportation'])); } catch (e) { console.warn('collegamenti', e); break; }
      if (dead || n !== seq) return;
      draw(); if (P[sel] === l) show(!touched);
    }
    if (dead || n !== seq || P.length <= 3 || !P.every(l => l.legs)) return;
    const keep = P[sel], bad = l => Math.abs(l.km / S.loop - 1);
    P.splice(P.indexOf(P.filter(l => l !== keep).sort((a, b) => bad(b) - bad(a))[0]), 1); sel = P.indexOf(keep); draw();
  }

  // ---------------------------------------------------------------- giri pubblici
  let off = 0, rows = [], chosen = null;
  async function giri(more = false) {
    const n = ++seq;
    if (!over) {
      over = L.layerGroup().addTo(map);
      $('#ctl').innerHTML = `<form id="rf" class="rfilt"><input type="search" id="q" placeholder="${$t('Titolo, luogo o pilota')}" value="${esc(S.q)}" aria-label="${$t('Cerca fra i giri')}">
        <select id="rsort" aria-label="${$t('Ordine')}"><option value="recent">${$t('Più recenti')}</option><option value="curves">${$t('Più curve al km')}</option><option value="lean">${$t('Più piega')}</option><option value="distance">${$t('Più lunghi')}</option><option value="near">${$t('Più vicini')}</option></select>
        <select id="period" aria-label="${$t('Periodo')}"><option value="all">${$t('Sempre')}</option><option value="30">${$t('Ultimo mese')}</option><option value="365">${$t('Ultimo anno')}</option></select></form>`;
      $('#rsort').value = S.rsort; $('#period').value = S.period;
      $('#rf').onsubmit = e => { e.preventDefault(); S.q = $('#q').value.trim(); $('#q').blur(); save(S); giri(); };
      $('#q').addEventListener('search', () => { if (!$('#q').value && S.q) { S.q = ''; save(S); giri(); } });
      for (const id of ['rsort', 'period']) $('#' + id).onchange = e => { S[id] = e.target.value; save(S); giri(); };
    }
    if (!more) { off = 0; rows = []; chosen = null; }
    markAt(0);
    const got = await api.searchPublic({ q: S.q || null, sort: S.rsort === 'near' && !at ? 'recent' : S.rsort, min_km: 0.5, lim: 30, off, near_lat: at?.lat ?? null, near_lon: at?.lon ?? null, since: S.period === 'all' ? null : new Date(Date.now() - (+S.period) * 864e5).toISOString() });
    if (dead || n !== seq) return;
    rows = rows.concat(got); off += got.length;
    $('#res').innerHTML = rows.length ? `<p class="small muted">${$t`I giri che i piloti hanno reso pubblici.${at ? ` ${$t`Distanze ${esc(from())}.`}` : ''}`}</p><div class="list">${rows.map(r => rideItem(r, { showOwner: true, extra: r.km_away != null ? $t`a ${fmtInt(r.km_away)} km` : '' })).join('')}</div>${got.length === 30 ? `<button class="btn block" id="more">${$t('Altri giri')}</button>` : ''}`
      : emptyBox(S.q || S.period !== 'all' ? $t('Nessun giro con questi filtri.') : $t('Ancora nessun giro pubblico. Il tuo lo rendi pubblico dalla sua pagina, in «Altre azioni».'));
    if ($('#more')) $('#more').onclick = () => giri(true);
    rides2map(!more);
  }
  function rides2map(fit) {
    over.clearLayers(); const all = [];
    const line = (r, sk) => {
      const on = chosen === r.id;
      if (on) L.polyline(sk.pts, { color: mapInk().halo, weight: 9, interactive: false }).addTo(over);
      if (!on) { L.polyline(sk.pts, { color: mapInk().line, weight: 2.6, opacity: chosen ? 0.35 : 0.62 }).on('click', e => { L.DomEvent.stopPropagation(e); chosen = r.id; rides2map(false); card(r); }).addTo(over); return; }
      for (let i = 1; i < sk.pts.length; i++) if (sk.lean[i - 1] != null) L.polyline([sk.pts[i - 1], sk.pts[i]], { color: leanColor(sk.lean[i - 1]), weight: 5, interactive: false }).addTo(over);
    };
    const S2 = rows.map(r => [r, readSketch(r.sketch)]).filter(x => x[1]);
    S2.filter(x => x[0].id !== chosen).forEach(x => { line(...x); all.push(...x[1].pts); });
    S2.filter(x => x[0].id === chosen).forEach(x => line(...x));
    // giri vecchi, ancora senza traccia leggera: un punto dove cominciano
    rows.filter(r => !r.sketch && r.start_lat != null).forEach(r => { const p = [r.start_lat, r.start_lon]; all.push(p); L.circleMarker(p, { radius: 6, color: mapInk().halo, weight: 2, fillColor: mapInk().line, fillOpacity: 1 }).on('click', e => { L.DomEvent.stopPropagation(e); card(r); }).addTo(over); });
    if (fit && all.length) map.fitBounds(L.latLngBounds(at && S.rsort === 'near' ? all.concat([[at.lat, at.lon]]) : all).pad(0.08), { animate: false, maxZoom: 13 });
  }
  function card(r) {
    const el = $('#pick'); el.hidden = false; el.innerHTML = rideItem(r, { showOwner: true }) + `<button class="btn icon ghost" aria-label="${$t('Chiudi')}">${I.close}</button>`;
    el.querySelector('button').onclick = () => { el.hidden = true; chosen = null; rides2map(false); };
  }

  const run = () => { pickCard(null); return tab === 'strade' ? strade() : tab === 'anello' ? anello() : giri(); };
  afterPaint(async () => {
    if (dead) return;
    drawMap(); if (tab === 'giri') map.on('click', () => { if (chosen) { chosen = null; rides2map(false); } });
    try { await run(); } catch (e) { if (!dead) $('#res').innerHTML = emptyBox(`<span class="err">${esc(api.errText(e))}</span>`); }
  });
  return () => { dead = true; layer?.remove?.(); map?.remove(); };
}
