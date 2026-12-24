// Giri, viste d'insieme: la mappa di tutte le strade fatte e il riepilogo di un mese o di un anno.
// Si caricano quando servono (rides.js), non all'avvio dell'app.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, sheet, shareFile, fmtKm, fmtInt, fmt1, curvesText, fmtDate, I, afterPaint, countUp, leanStrip, emptyBox, linkRow, fmtDay } from '../ui.js';
import { nav } from '../app.js';
import { decode } from '../track.js';
import { makeMap, legendControl, GRADIENT } from '../map.js';
import { mapInk } from '../theme.js';
import { loadRoads, roadsOf, roadName, CATALOG_V } from '../roads.js';
import { readSketch } from '../sketch.js';
import { sums, columns, keyOf, periodName, uniqueKm, recapImage } from '../recap.js';
import { roadItem, fillShapes, fillInfo, roadsLayer, leanColor, LEAN_MAX } from './explore.js';
import { rideItem, ridesTop, newRide } from './rides.js';
import { $t } from '../i18n.js';

const cap = s => s.replace(/^./, m => m.toUpperCase());
const missing = r => !r.pending && (!r.sketch || r.roads_v !== CATALOG_V);

// ------------------------------------------------------------------ Mappa: tutte le mie strade
export async function viewMyMap(app) {
  const [got, passes, cat, bikes, pending] = await Promise.all([api.mySketches(), api.soon(api.myRoadRides(), []), loadRoads().catch(() => null), api.soon(api.garage(), []), api.myPending()]), rides = api.withPending(got, pending);
  const F = { year: '', bike: '', dim: false, sort: 'lean', ...JSON.parse(sessionStorage.getItem('piega_mappa') || '{}') }, save = () => sessionStorage.setItem('piega_mappa', JSON.stringify(F));
  const years = [...new Set(rides.map(r => keyOf(r.started_at)))]; if (F.year && !years.includes(F.year)) F.year = ''; if (F.bike && !bikes.some(b => b.id === F.bike)) F.bike = '';
  let dead = false, map = null, over = null, sel = null, other = null, shown = [], more = 10;
  const all = rides.map(r => ({ r, sk: readSketch(r.sketch) }));
  const ctl = `${years.length > 1 ? `<div class="chips" role="group" aria-label="${$t('Anno')}">${['', ...years].map(y => `<button class="chip${y === F.year ? ' on' : ''}" aria-pressed="${y === F.year}" data-y="${y}">${y || $t('Sempre')}</button>`).join('')}</div>` : ''}
${bikes.length > 1 ? `<select id="bike" aria-label="${$t('Moto')}"><option value="">${$t('Tutte le moto')}</option>${bikes.map(b => `<option value="${b.id}"${b.id === F.bike ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>` : ''}`.trim();
  app.innerHTML = `<div class="page">${ridesTop('mappa')}${!rides.length ? emptyBox($t('Qui compaiono tutte le strade che fai, colorate per piega. Serve il primo giro.'), newRide()) : `<div class="xgrid">
    ${ctl ? `<div class="xctl" id="ctl">${ctl}</div>` : ''}
    <div class="xmap"><div class="map" id="map"></div><div id="pick" class="mcard" hidden></div></div>
    <div class="xlist" id="res"></div></div>`}</div>${nav('rides')}`;
  if (!rides.length) return;
  $$('[data-y]').forEach(b => b.onclick = () => { F.year = b.dataset.y; save(); $$('[data-y]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); draw(true); });
  if ($('#bike')) $('#bike').onchange = e => { F.bike = e.target.value; save(); draw(true); };

  function draw(fit) {
    shown = all.filter(({ r }) => (!F.year || keyOf(r.started_at) === F.year) && (!F.bike || r.bike_id === F.bike)); pick(null);
    lines(); if (fit) { const p = shown.flatMap(s => s.sk?.pts || []); if (p.length) map.fitBounds(L.latLngBounds(p).pad(0.05), { animate: false }); }
    list();
  }
  // una linea sola per colore, con dentro i pezzi di tutti i giri: duecento giri si spostano fluidi
  function lines() {
    over.clearLayers(); const B = 14, col = Array.from({ length: B }, () => []);
    for (const { sk } of shown) if (sk) { let run = null, was = -1; for (let i = 1; i < sk.pts.length; i++) { const l = sk.lean[i - 1]; if (l == null) { was = -1; continue; } const b = Math.min(B - 1, Math.floor(Math.abs(l) / LEAN_MAX * B)); if (b !== was) { run = [sk.pts[i - 1]]; col[b].push(run); was = b; } run.push(sk.pts[i]); } }
    L.polyline(col.flat(), { color: mapInk().halo, weight: 6, opacity: 0.85, interactive: false }).addTo(over);
    col.forEach((g, b) => g.length && L.polyline(g, { color: leanColor((b + 0.5) / B * LEAN_MAX), weight: 3.2, interactive: false, lineJoin: 'round' }).addTo(over));
  }
  // tocco: i giri che passano di lì, dal più recente
  function pick(at) {
    const el = $('#pick'); sel?.remove(); sel = null; el.hidden = true; if (!at) return;
    const p = map.latLngToLayerPoint(at), z = map.getZoom(), near = [];
    for (const s of shown) if (s.sk) { const P = s.sk.pts.map(q => map.project(q, z)._subtract(map.getPixelOrigin())); let d = Infinity; for (let i = 1; i < P.length; i++) d = Math.min(d, L.LineUtil.pointToSegmentDistance(p, P[i - 1], P[i])); if (d < 18) near.push(s); }
    if (!near.length) return;
    let k = 0; const show = () => {
      const { r, sk } = near[k]; sel?.remove(); sel = L.layerGroup().addTo(map); L.polyline(sk.pts, { color: mapInk().halo, weight: 11, interactive: false }).addTo(sel); L.polyline(sk.pts, { color: mapInk().line, weight: 5, interactive: false }).addTo(sel);
      el.hidden = false; el.innerHTML = `<div class="grow">${rideItem(r)}${near.length > 1 ? `<div class="mnav"><button class="btn icon ghost" data-d="-1" aria-label="${$t('Giro precedente')}">${I.back}</button><span class="small muted">${$t`${k + 1} di ${near.length} giri passati di qui`}</span><button class="btn icon ghost" data-d="1" aria-label="${$t('Giro successivo')}">${I.fwd}</button></div>` : ''}</div><button class="btn icon ghost" data-x aria-label="${$t('Chiudi')}">${I.close}</button>`;
      el.querySelector('[data-x]').onclick = () => pick(null); el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { k = (k + +b.dataset.d + near.length) % near.length; show(); });
    }; show();
  }
  function list() {
    const ids = new Set(shown.map(s => s.r.id)), my = api.sumRoads(passes.filter(p => ids.has(p.ride_id))), done = cat ? Object.keys(my).filter(id => cat.byId.has(id)).map(id => cat.byId.get(id)) : [], s = sums(shown.map(x => x.r)), by = { lean: r => -my[r.id].lean, score: r => -(my[r.id].score ?? 0), last: r => -Date.parse(my[r.id].last), best: r => -r.pts }[F.sort];
    done.sort((a, b) => by(a) - by(b)); const part = done.slice(0, more), uk = uniqueKm(shown.filter(x => x.sk).map(x => x.sk.pts));
    const stat = (v, u, l) => `<div class="stat"><b class="cu">${v}${u ? `<small>${u}</small>` : ''}</b><span>${l}</span></div>`;
    $('#res').innerHTML = `<div class="stats">${stat(fmtInt(uk), 'km', $t('Di strade diverse'))}${stat(fmtInt(s.m / 1000), 'km', $t('In tutto'))}${stat(fmtInt(done.length), '', $t('Strade belle fatte'))}</div><p class="small muted" id="fill" hidden></p>
      ${cat ? `<label class="check"><input type="checkbox" id="dim" ${F.dim ? 'checked' : ''}><span><b>${$t('Mostra le strade belle che ti mancano')}</b><span class="small muted">${$t`Senza colore sulla mappa. Toccane una per vedere com'è.`}</span></span></label>` : ''}
      ${done.length ? `<div class="xh ru"><h3>${$t('Strade belle fatte')}</h3>${done.length > 1 ? `<select id="rs" aria-label="${$t('Ordine')}"><option value="lean">${$t('Più piega')}</option><option value="score">${$t('Voto più alto')}</option><option value="last">${$t('Ultime fatte')}</option><option value="best">${$t('Più belle')}</option></select>` : ''}</div><div class="list">${part.map(r => roadItem(r, { my: my[r.id] })).join('')}</div>${done.length > more ? `<button class="btn block" id="more">${$t`Mostrane altre (${done.length - more})`}</button>` : ''}` : cat && !shown.some(x => missing(x.r)) ? `<p class="empty">${$t('Nessuna strada del catalogo ancora fatta per intero. In <a href="#/esplora">Esplora</a> trovi quelle vicine a te.')}</p>` : ''}`;
    countUp($('#res')); fillShapes($('#res'), part, my); fillInfo($('#res'), part.map(r => r.id)); if (busy) $('#fill').hidden = false, $('#fill').innerHTML = busy; else offer();
    if ($('#rs')) { $('#rs').value = F.sort; $('#rs').onchange = e => { F.sort = e.target.value; more = 10; save(); list(); }; }
    if ($('#more')) $('#more').onclick = () => { more += 20; list(); };
    if ($('#dim')) { $('#dim').onchange = e => { F.dim = e.target.checked; save(); undone(my); }; undone(my); }
  }
  function undone(my) {
    other?.remove(); other = null; if (!F.dim || !cat) return;
    other = roadsLayer(map, cat.list.filter(r => !my[r.id]), { onPick: r => go('#/strada/' + r.id) });
  }
  // giri di prima delle strade belle: si completano da soli se sono pochi, altrimenti lo decide chi guarda
  let busy = '', failed = false;
  const todo = () => all.filter(x => missing(x.r));
  function offer() {
    const n = todo().length, el = $('#fill'); if (!n || !cat || !navigator.onLine) return;
    if (n <= 10 && !failed) return complete();
    // andata male una volta (rete finta, server fermo) si riprova solo se lo chiede chi guarda
    el.hidden = false; el.innerHTML = (failed ? `${$t`Le strade belle di ${n === 1 ? $t('un giro') : n + $t(' giri')} non sono ancora complete.`} ` : `${$t`In ${n} giri non ho ancora cercato le strade belle: va riletta la traccia di ognuno (circa ${fmtInt(n * 0.4) || 1} MB).`} `) + `<button class="lnk" id="go">${failed ? $t('Riprova') : $t('Cercale adesso')}</button>`; $('#go').onclick = complete;
  }
  async function complete() {
    if (busy) return; failed = false; const L2 = todo(), say = t => { busy = t; const el = $('#fill'); if (el) { el.hidden = !t; el.innerHTML = t; } };
    for (const [k, x] of L2.entries()) {
      if (dead) return; say($t`Cerco le strade belle nei giri di prima: ${k + 1} di ${L2.length}…`);
      try {
        const S = decode((await api.readRide(x.r.id))?.track); if (S.length < 2) { x.r.roads_v = CATALOG_V; x.r.sketch ||= '-'; continue; }
        if (!x.r.sketch) { Object.assign(x.r, await api.fillSummary(x.r.id, S)); x.sk = readSketch(x.r.sketch); }
        const found = await roadsOf(S, cat.list); await api.saveRoadRides(x.r.id, found, CATALOG_V); x.r.roads_v = CATALOG_V;
        for (let i = passes.length - 1; i >= 0; i--) if (passes[i].ride_id === x.r.id) passes.splice(i, 1);
        passes.push(...found.map(f => ({ road_id: f.r.id, ride_id: x.r.id, curves: f.curves, lean: f.lean, lean_max: f.lean_max, score: f.score, at: x.r.started_at })));
      } catch (e) { console.warn('strade del giro', e); failed = true; break; }
      await new Promise(r => setTimeout(r, 30));
    }
    say(''); if (!dead) { lines(); list(); }
  }
  afterPaint(() => {
    if (dead) return;
    map = makeMap($('#map'), { renderer: L.canvas({ tolerance: 10, padding: 0.3 }) }); map.setView([42.5, 12.5], 5); over = L.layerGroup().addTo(map); map.on('click', e => pick(e.latlng));
    legendControl(map).set(`<b>${$t('Piega')}</b><i class="grad" style="background:${GRADIENT}"></i><span class="ends"><span>0°</span><span>${LEAN_MAX}°</span></span>`);
    draw(true);
  });
  return () => { dead = true; other?.remove(); map?.remove(); };
}

// ------------------------------------------------------------------ Riepilogo di un mese o di un anno
export async function viewRecap(app, key0) {
  // senza rete bastano i numeri dell'elenco, che è già sul telefono
  const numbers = async () => await api.soon(api.mySketches(), null) || api.myRides();
  const [got, passes, cat, pending] = await Promise.all([numbers(), api.soon(api.myRoadRides(), []), loadRoads().catch(() => null), api.myPending()]), rides = api.withPending(got, pending);
  if (!rides.length) { app.innerHTML = `<div class="page">${ridesTop('riepilogo')}${emptyBox($t('Il riepilogo di ogni mese e di ogni anno: strada fatta, curve, piega e voto. Serve il primo giro.'), newRide())}</div>${nav('rides')}`; return; }
  const month = key0 ? key0.length > 4 : false, keys = [...new Set(rides.map(r => keyOf(r.started_at, month)))].sort(), key = keys.includes(key0) ? key0 : keys[keys.length - 1], at = keys.indexOf(key);
  const mine = rides.filter(r => keyOf(r.started_at, month) === key), s = sums(mine), cols = columns(mine, key), prev = at > 0 ? sums(rides.filter(r => keyOf(r.started_at, month) === keys[at - 1])) : null;
  // strade belle del periodo, e quante per la prima volta
  const ids = new Set(mine.map(r => r.id)), all = api.sumRoads(passes), now = Object.keys(api.sumRoads(passes.filter(p => ids.has(p.ride_id)))).filter(id => !cat || cat.byId.has(id)), fresh = now.filter(id => keyOf(all[id].first, month) === key);
  const link = k => '#/giri/riepilogo/' + k, stat = (v, u, l) => `<div class="stat"><b class="cu">${v}${u ? `<small>${u}</small>` : ''}</b><span>${l}</span></div>`, hrs = sec => (sec < 3600 ? [fmtInt(sec / 60), 'min'] : [fmtInt(sec / 3600), 'h']);
  const top = Math.max(...cols.map(c => c.m), 1), hiLean = Math.max(...cols.map(c => c.typ || 0)), hiScore = Math.max(...cols.map(c => c.score || 0));
  const best = (r, l, v, u) => (r ? `<a class="item" href="#/giro/${r.id}"><div class="grow"><div class="t">${l}</div><div class="s">${esc(r.title)}, ${fmtDay(r.started_at)}</div></div><div class="k"><b>${v}</b>${u ? `<span>${u}</span>` : ''}</div></a>` : '');
  app.innerHTML = `<div class="page">${ridesTop('riepilogo')}
    <div class="rnav"><button class="btn icon ghost" id="pv" aria-label="${$t('Periodo precedente')}" ${at ? '' : 'disabled'}>${I.back}</button><h2>${cap(periodName(key))}</h2><button class="btn icon ghost" id="nx" aria-label="${$t('Periodo successivo')}" ${at < keys.length - 1 ? '' : 'disabled'}>${I.fwd}</button>
      <div class="chips" role="group" aria-label="${$t('Quanto lungo')}">${[[$t('Mese'), true], [$t('Anno'), false]].map(([t, m]) => `<button class="chip${m === month ? ' on' : ''}" aria-pressed="${m === month}" data-m="${m}">${t}</button>`).join('')}</div></div>
    <div class="rgrid"><div class="rcol1">
      <div class="hero paper"><div class="lbl">${$t('Strada fatta')}</div><div class="big cu">${fmtInt(s.m / 1000)}<small> km</small></div><p>${$t`${s.n === 1 ? $t('Un giro') : s.n + $t(' giri')} in ${s.days === 1 ? $t('un giorno') : s.days + $t(' giorni')}.${prev ? ` ${month ? cap(periodName(keys[at - 1])) : $t`Nel ${keys[at - 1]}`}: ${fmtInt(prev.m / 1000)} km.` : ''}`}</p></div>
      ${month ? `<div class="mdays" aria-hidden="true">${cols.map(c => `<span><i style="height:${c.m ? Math.max(4, c.m / top * 100) : 0}%"></i><em>${c.k % 7 ? '' : c.label}</em></span>`).join('')}</div>`
        : `<div class="ycols" role="group" aria-label="${$t('Mese per mese')}"><div class="yh" aria-hidden="true"><span></span><span>${$t('piega')}</span><span>${$t('voto')}</span></div>${cols.map(c => `<button ${c.n ? '' : 'disabled'} data-k="${c.key}" aria-label="${cap(c.label)}: ${c.n ? `${fmtInt(c.m / 1000)} km, ${c.n === 1 ? $t('un giro') : c.n + $t(' giri')}${c.typ ? $t`, piega tipica ${fmtInt(c.typ)}°` : ''}${c.score ? $t`, voto ${fmt1(c.score)}` : ''}` : $t('nessun giro')}"><span class="bar"><b>${c.n ? fmtInt(c.m / 1000) : ''}</b><i style="height:${c.n ? Math.max(2, c.m / top * 100) : 0}%"></i></span><em>${c.label[0]}</em><span class="v${c.typ && c.typ === hiLean ? ' hi' : ''}">${c.typ ? fmtInt(c.typ) + '°' : ''}</span><span class="v">${c.score ? (c.score === hiScore ? `<b>${fmt1(c.score)}</b>` : fmt1(c.score)) : ''}</span></button>`).join('')}</div>
        <p class="small muted">${$t('Chilometri al mese; sotto, piega tipica e voto. Tocca un mese per aprirlo.')}</p>`}
    </div><div class="rcol2">
      <div class="stats">${stat(...hrs(s.sec), $t('In movimento'))}${stat(fmtInt(s.curves), '', $t('Curve'))}${stat(s.score != null ? fmt1(s.score) : '–', '', $t('Voto di guida'))}${stat(s.typ != null ? fmtInt(s.typ) + '°' : '–', '', $t('Piega tipica'))}${stat(fmtInt(now.length), '', $t('Strade belle'))}${stat(fmtInt(fresh.length), '', $t('Per la prima volta'))}</div>
      ${s.left || s.right ? `<h3>${$t('Piega massima')}</h3><div class="ride"><div class="rl big" role="img" aria-label="${$t`${fmtInt(s.left)}° a sinistra, ${fmtInt(s.right)}° a destra`}"><b class="l">${fmtInt(s.left)}°</b>${leanStrip(s.left, s.right)}<b class="r">${fmtInt(s.right)}°</b></div></div>` : ''}
      <button class="btn primary block" id="img">${I.share} ${$t('Immagine da condividere')}</button>
      ${s.n > 1 ? `<h3>${$t('I migliori')}</h3><div class="list one">${best(s.leanest, $t('Piega più forte'), s.leanest ? fmtInt(Math.max(s.leanest.max_lean_left || 0, s.leanest.max_lean_right || 0)) + '°' : '')}${best(s.best, $t('Voto più alto'), s.best ? fmt1(s.best.score) : '')}${best(s.longest, $t('Giro più lungo'), s.longest ? fmtKm(s.longest.distance_m) : '', 'km')}</div>` : ''}
      ${fresh.length && cat ? `<h3 class="mh"><span>${$t('Strade belle nuove')}</span><a href="#/giri/mappa">${$t('Sulla mappa')}</a></h3><div class="setl">${fresh.slice(0, 8).map(id => linkRow('#/strada/' + id, esc(roadName(cat.byId.get(id))), $t`${fmtInt(cat.byId.get(id).curves)} curve`)).join('')}</div>${fresh.length > 8 ? `<p class="small muted">${$t`E altre ${fresh.length - 8}.`}</p>` : ''}` : ''}
    </div></div>
    ${month ? `<h3>${$t('I giri')}</h3><div class="list">${mine.map(r => rideItem(r)).join('')}</div>` : ''}
  </div>${nav('rides')}`;
  countUp(app);
  // cambiare mese non è una pagina nuova: «Indietro» torna da dove si è arrivati, non ripassa da ogni mese guardato
  const to = k => go(link(k), { replace: true });
  $('#pv').onclick = () => to(keys[at - 1]); $('#nx').onclick = () => to(keys[at + 1]);
  $$('.rnav [data-m]').forEach(b => b.onclick = () => { const m = b.dataset.m === 'true'; if (m === month) return; to(keyOf(mine[0].started_at, m)); });
  $$('.ycols [data-k]').forEach(b => b.onclick = () => go(link(b.dataset.k)));
  $('#img').onclick = async e => {
    const b = e.currentTarget, who = me.profile?.display_name || ''; b.disabled = true;
    try {
      const blob = await recapImage({ title: month ? cap(periodName(key)) : $t`Il ${key} in moto`, who, rides: [...mine].sort((a, c) => c.distance_m - a.distance_m), s, roads: now.length, leanMax: LEAN_MAX }), url = URL.createObjectURL(blob);
      sheet(`<h2>${$t('Il tuo riepilogo')}</h2><img class="recimg" src="${url}" alt="${esc(cap(periodName(key)))}: ${fmtInt(s.m / 1000)} km, ${curvesText(s.curves)}"><button class="btn primary block" id="send">${I.share} ${$t('Condividi')}</button>`,
        el => { el.querySelector('#send').onclick = () => shareFile(blob, `piega-${key}.png`); }, { onClose: () => URL.revokeObjectURL(url) });
    } catch (er) { console.warn('immagine', er); toast($t('Immagine non riuscita: riprova.')); }
    b.disabled = false;
  };
}
