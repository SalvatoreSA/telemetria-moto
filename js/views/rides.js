// Giri: l'elenco dei propri e di quelli condivisi (la pagina di un giro è in ride.js).
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, toast, fmtKm, fmtDur, fmtDate, fmtInt, fmt1, leanStrip } from '../ui.js';
import { nav, topbar, refresh } from '../app.js';


export function rideItem(r, { showOwner, extra = '' } = {}) {
  const sub = [fmtDate(r.started_at), r.place, showOwner && (r.profiles?.display_name || r.owner_name), r.groups?.name].filter(Boolean).map(esc).join(' · ');
  // i due massimi del giro sulla scala della piega (firma dell'identità, leanStrip in ui.js)
  // riga da tabella: titolo e data, poi i due massimi ai lati della scala della piega
  const L = r.max_lean_left || 0, R = r.max_lean_right || 0, lean = Math.max(L, R, r.max_lean || 0);
  const info = [`${fmtKm(r.distance_m)} km`, fmtDur(r.duration_s), r.curves ? `${fmtInt(r.curves)} curve` : '', r.score != null ? `voto ${fmt1(r.score)}` : '', L || R ? '' : `piega ${fmtInt(lean)}°`, extra].filter(Boolean).join(' · ');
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
