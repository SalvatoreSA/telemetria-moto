// Pannelli della pagina del giro: scelta del giro da confrontare, altre azioni, condivisione.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, esc, go, toast, sheet, confirmBox, promptBox, share, shareFile, fmtKm, fmtDate, fmtInt, fmt1, I } from '../ui.js';
import { refresh } from '../app.js';
import { toGPX, toCSV } from '../track.js';

// Scelta di un giro da mettere a confronto; not: quelli già a confronto. cb riceve il giro, o null se si
// chiude il pannello senza scegliere
export async function pickCompare(ride, not, cb) {
  const [mine, group, shared] = await Promise.all([
    me.id ? api.myRides() : [],
    ride.group_id && me.id ? api.groupRides(ride.group_id).catch(() => []) : [],
    me.id ? api.sharedWithMe().catch(() => []) : [],
  ]);
  const seen = new Set([ride.id, ...not]);
  // prima i giri che passano dalla stessa zona (i riquadri delle tracce si sovrappongono)
  const near = r => ride.min_lat != null && r.min_lat != null && r.max_lat >= ride.min_lat - 0.002 && r.min_lat <= ride.max_lat + 0.002
    && r.max_lon >= ride.min_lon - 0.003 && r.min_lon <= ride.max_lon + 0.003;
  const all = [...group, ...mine, ...shared].filter(r => !seen.has(r.id) && seen.add(r.id))
    .map(r => ({ ...r, near: near(r) })).sort((a, b) => (b.near - a.near) || (new Date(b.started_at) - new Date(a.started_at)));
  if (!all.length) { toast('Non ci sono altri giri da confrontare.'); return cb(null); }
  sheet(`<h2>Confronta con</h2><p class="small muted">Il confronto trova i tratti di strada percorsi da entrambi i giri, nello stesso verso, e misura chi ci ha messo meno.</p><div class="list">${all.map(r => `<button class="item" data-id="${r.id}" style="text-align:left;width:100%"><div class="grow"><div class="t">${esc(r.title)}${r.near ? ' <span class="pill">stessa zona</span>' : ''}</div><div class="s">${esc([fmtDate(r.started_at), r.profiles?.display_name, r.lean_typ ? `piega tipica ${fmtInt(r.lean_typ)}°` : '', r.score != null ? `voto ${fmt1(r.score)}` : ''].filter(Boolean).join(' · '))}</div></div><div class="k"><b>${fmtKm(r.distance_m)}</b><span>km</span></div></button>`).join('')}</div><button class="btn block" data-close style="margin-top:12px">Annulla</button>`,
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
    Sensori di movimento: ${n(q.imu?.hz, 1)} letture al secondo, ${q.imu?.gaps === 1 ? 'un buco' : n(q.imu?.gaps) + ' buchi'} oltre 50 ms (${n(q.imu?.lost_s, 1)} s).<br>
    GPS: ${n(q.gps?.hz, 2)} posizioni al secondo, precisione ${n(q.gps?.acc50, 1)} m (metà dei punti) / ${n(q.gps?.acc95, 1)} m (95%),
    ${n(q.gps?.no_speed)} senza velocità, ${n(q.gps?.coast)} estrapolate (galleria), ${n(q.gps?.rejected)} velocità scartate${lag ? `, ritardo ${n(lag.lag, 2)} s` : ''}.<br>
    ${q.blind ? `Senza GPS (posizione stimata): ${n(q.blind / 10, 1)} s.<br>` : ''}
    La G laterale è calcolata (velocità × imbardata), non misurata.</p></details>`;
}

// Azioni meno usate, in un pannello: GPX e CSV per tutti, il resto solo per il proprietario.
export function moreSheet(ride, { own, samples, track }) {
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
      try { await api.skipLean(ride.id); toast('Rimesse: ho rifatto i massimi'); refresh(); } catch (e) { toast(api.errText(e)); }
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

export async function shareSheet(ride) {
  const render = async (el) => {
    const [shares] = await Promise.all([api.rideShares(ride.id), api.rideLink(ride.id).then(r => Object.assign(ride, r))]);
    el.innerHTML = `<h2>Condividi</h2>
      <h3>Con un link</h3>
      <label class="check"><input type="checkbox" id="ls" ${ride.link_shared ? 'checked' : ''}><span><b>Chi ha il link può vederlo</b><span class="small muted">Anche senza account. Se lo togli, i link già mandati non valgono più.</span></span></label>
      <button class="btn block" id="sl" style="margin-top:8px" ${ride.link_shared ? '' : 'disabled'}>${I.share} Manda il link</button>
      <h3>Con persone di Piega</h3>
      <form id="sf" class="row"><input type="text" id="su" placeholder="Nome utente" autocomplete="off" autocapitalize="none" class="grow" style="flex:1"><button class="btn primary">Condividi</button></form>
      <div class="list" style="margin-top:8px">${shares.map(s => `<div class="item"><div class="grow"><div class="t">${esc(s.profiles?.display_name)}</div><div class="s">@${esc(s.profiles?.username)}</div></div><button class="btn sm danger" data-un="${s.user_id}">Togli</button></div>`).join('') || '<p class="small muted">Non condiviso con nessuno.</p>'}</div>
      <button class="btn block" data-close style="margin-top:16px">Chiudi</button>`;
    el.querySelector('#ls').onchange = async e => {
      try { await api.updateRide(ride.id, { link_shared: e.target.checked }); Object.assign(ride, await api.rideLink(ride.id)); } catch (er) { toast(api.errText(er)); }
      e.target.checked = ride.link_shared; el.querySelector('#sl').disabled = !ride.link_shared;
    };
    el.querySelector('#sl').onclick = () => share({ title: ride.title, text: `Il mio giro «${ride.title}» su Piega`, url: location.origin + location.pathname + '#/s/' + ride.share_token });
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
