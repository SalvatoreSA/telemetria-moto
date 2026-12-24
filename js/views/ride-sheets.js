// Pannelli della pagina del giro: scelta del giro da confrontare, altre azioni, condivisione.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, esc, toast, sheet, confirmBox, promptBox, share, shareFile, fmtKm, fmtDate, fmtInt, fmt1, I, waitBox } from '../ui.js';
import { refresh, goBack } from '../app.js';
import { toGPX, toCSV } from '../track.js';
import { $t, LOCALE } from '../i18n.js';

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
  if (!all.length) { toast($t('Non ci sono altri giri da confrontare.')); return cb(null); }
  let chosen = null;
  sheet(`<h2>${$t('Confronta con')}</h2><p class="muted">${$t('Il confronto trova i tratti di strada percorsi da entrambi i giri, nello stesso verso, e misura chi ci ha messo meno.')}</p><div class="list one">${all.map(r => `<button class="item" data-id="${r.id}"><div class="grow"><div class="t">${esc(r.title)}${r.near ? ` <span class="pill">${$t('stessa zona')}</span>` : ''}</div><div class="s">${esc([fmtDate(r.started_at), r.profiles?.display_name, r.lean_typ ? $t`piega tipica ${fmtInt(r.lean_typ)}°` : '', r.score != null ? $t`voto ${fmt1(r.score)}` : ''].filter(Boolean).join(' · '))}</div></div><div class="k"><b>${fmtKm(r.distance_m)}</b><span>km</span></div></button>`).join('')}</div>`,
    (el, close) => el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { chosen = all.find(r => r.id === b.dataset.id); close(); }), { onClose: () => cb(chosen) });
}

// Le letture arrivate in ritardo sono tutte lì, rimesse al loro istante (pace in js/recorder.js): non sono buchi. I giri salvati prima della
// v46 non lo sapevano dire (niente late) e contavano ogni ritardo come un buco.
function sensorHoles(q, n) {
  if (!q?.gaps) return $t('nessuna mancante');
  const holes = k => (k === 1 ? $t`un buco oltre 50 ms (${n(q.lost_s, 1)} s)` : $t`${n(k)} buchi oltre 50 ms (${n(q.lost_s, 1)} s)`); if (q.late == null) return holes(q.gaps);
  return [q.late ? (q.late === 1 ? $t('una volta arrivate in ritardo e rimesse al loro posto') : $t`${n(q.late)} volte arrivate in ritardo e rimesse al loro posto`) : '', q.gaps > q.late ? holes(q.gaps - q.late) : $t('nessuna persa')].filter(Boolean).join(', ');
}

// Qualità dei dati registrata col giro (giri da dicembre 2026): frequenze reali e GPS.
function qualityHtml(q) {
  const n = (x, d = 0) => x == null ? '–' : Number(x).toLocaleString(LOCALE, { maximumFractionDigits: d });
  const lag = q.gps?.lag;
  return `<details class="small muted"><summary>${$t('Qualità dei dati')}</summary><p>${[$t`Sensori di movimento: ${n(q.imu?.hz, 1)} letture al secondo, ${sensorHoles(q.imu, n)}.`,
    $t`GPS: ${n(q.gps?.hz, 2)} posizioni al secondo, precisione ${n(q.gps?.acc50, 1)} m (metà dei punti) / ${n(q.gps?.acc95, 1)} m (95%), ${n(q.gps?.no_speed)} senza velocità, ${n(q.gps?.coast)} estrapolate (galleria), ${n(q.gps?.rejected)} velocità scartate.`,
    lag ? $t`Ritardo del GPS: ${n(lag.lag, 2)} s.` : '', q.blind ? $t`Senza GPS (posizione stimata): ${n(q.blind / 10, 1)} s.` : '', $t('La G laterale è calcolata (velocità × imbardata), non misurata.')].filter(Boolean).join('<br>')}</p></details>`;
}

// Azioni meno usate, in un pannello: GPX e CSV per tutti, il resto solo per il proprietario.
export function moreSheet(ride, { own, samples, track }) {
  const quality = track?.quality;
  sheet(`<h2>${$t('Altre azioni')}</h2><div class="stack">
    ${own ? `<label class="check"><input type="checkbox" id="pub" ${ride.visibility === 'public' ? 'checked' : ''}><span><b>${$t('Pubblico')}</b><span class="small muted">${$t('Chiunque lo trova in Esplora.')}${ride.group_id ? $t(' È di un\'uscita: il gruppo lo vede comunque.') : ''}</span></span></label>
    <div id="bikeBox"></div>
    <button class="btn" id="ren">${$t('Rinomina')}</button>
    ${track?.skip?.length ? `<button class="btn" id="unskip">${$t('Rimetti le pieghe tolte')}</button>` : ''}` : ''}
    ${samples.length >= 2 ? `<div class="row"><button class="btn grow" id="gpxBtn">${$t('Esporta GPX')}</button><button class="btn grow" id="csvBtn">${$t('Esporta CSV')}</button></div><p class="small muted">${$t('GPX: la traccia, per navigatori e altre app. CSV: tutti i canali, per un foglio di calcolo.')}</p>` : ''}
    ${quality ? qualityHtml(quality) : ''}
    ${own ? `<button class="btn danger" id="del">${I.trash} ${$t('Elimina il giro')}</button>` : ''}</div>`, (el, close) => {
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
      try { await api.skipLean(ride.id); toast($t('Rimesse: ho rifatto i massimi')); refresh(); } catch (e) { toast(api.errText(e)); }
    };
    api.garage().then(bikes => {
      if (!bikes.length || !q('#bikeBox')) return;
      q('#bikeBox').innerHTML = `<label class="f">${$t('Moto')}<select id="rb"><option value="">${$t('Nessuna')}</option>${bikes.map(b => `<option value="${b.id}" ${b.id === ride.bike_id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>`;
      q('#rb').onchange = async e => {
        const v = e.target.value || null;
        try { await api.updateRide(ride.id, { bike_id: v }); ride.bike_id = v; toast($t('Salvato')); } catch (er) { e.target.value = ride.bike_id || ''; toast(api.errText(er)); }
      };
    }).catch(() => {});
    q('#ren').onclick = async () => {
      close();
      const t = await promptBox($t('Titolo del giro'), { value: ride.title });
      if (!t) return;
      await api.updateRide(ride.id, { title: t }); ride.title = t; $('#ttl').textContent = t; toast($t('Rinominato'));
    };
    q('#pub').onchange = async e => {
      const v = e.target.checked ? 'public' : 'private';
      try { await api.updateRide(ride.id, { visibility: v }); ride.visibility = v; toast(v === 'public' ? $t('Ora è pubblico') : $t('Non è più pubblico')); }
      catch (er) { e.target.checked = !e.target.checked; toast(api.errText(er)); }
    };
    q('#del').onclick = async () => {
      close();
      if (!(await confirmBox($t('Eliminare il giro? Non si potrà recuperare.'), $t('Elimina'), true))) return;
      await api.deleteRide(ride.id); toast($t('Giro eliminato')); goBack('#/giri');
    };
  });
}

export async function shareSheet(ride) {
  const render = async (el) => {
    const [shares] = await Promise.all([api.rideShares(ride.id), api.rideLink(ride.id).then(r => Object.assign(ride, r))]);
    el.innerHTML = `<h2>${$t('Condividi')}</h2>
      <h3>${$t('Con un link')}</h3>
      <label class="check"><input type="checkbox" id="ls" ${ride.link_shared ? 'checked' : ''}><span><b>${$t('Chi ha il link può vederlo')}</b><span class="small muted">${$t('Anche senza account. Se lo togli, i link già mandati non valgono più.')}</span></span></label>
      <button class="btn block" id="sl" ${ride.link_shared ? '' : 'disabled'}>${I.share} ${$t('Manda il link')}</button>
      <h3>${$t('Con persone di Piega')}</h3>
      <form id="sf" class="row"><input type="text" id="su" placeholder="${$t('Nome utente')}" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="${$t('Nome utente')}" class="grow"><button class="btn primary">${$t('Condividi')}</button></form>
      <div class="list one">${shares.map(s => `<div class="item"><div class="grow"><div class="t">${esc(s.profiles?.display_name)}</div><div class="s">@${esc(s.profiles?.username)}</div></div><button class="btn sm" data-un="${s.user_id}">${$t('Togli')}</button></div>`).join('') || `<p class="muted">${$t('Per ora non è condiviso con nessuno.')}</p>`}</div>`;
    el.querySelector('#ls').onchange = async e => {
      try { await api.updateRide(ride.id, { link_shared: e.target.checked }); Object.assign(ride, await api.rideLink(ride.id)); } catch (er) { toast(api.errText(er)); }
      e.target.checked = ride.link_shared; el.querySelector('#sl').disabled = !ride.link_shared;
    };
    el.querySelector('#sl').onclick = () => share({ title: ride.title, text: $t`Il mio giro «${ride.title}» su Piega`, url: location.origin + location.pathname + '#/s/' + ride.share_token });
    el.querySelector('#sf').onsubmit = async e => {
      e.preventDefault();
      const u = el.querySelector('#su').value.trim(); if (!u) return;
      try { const p = await api.shareRideWith(ride.id, u); toast($t`Condiviso con ${p.display_name}`); render(el); }
      catch (er) { toast(api.errText(er)); }
    };
    el.querySelectorAll('[data-un]').forEach(b => b.onclick = async () => { await api.unshareRide(ride.id, b.dataset.un); render(el); });
  };
  sheet(`<h2>${$t('Condividi')}</h2>${waitBox($t('Carico…'))}`, el => render(el));
}
