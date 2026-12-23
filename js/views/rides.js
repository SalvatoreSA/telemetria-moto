// Giri: l'elenco dei propri e di quelli condivisi (la pagina di un giro è in ride.js).
import * as api from '../api.js';
import { $, $$, esc, toast, fmtKm, fmtDur, fmtDate, fmtInt, fmt1, leanStrip } from '../ui.js';
import { nav, topbar, refresh } from '../app.js';
import { keyOf, periodName } from '../recap.js';

export function rideItem(r, { showOwner, extra = '' } = {}) {
  const sub = [showOwner && (r.profiles?.display_name || r.owner_name), fmtDate(r.started_at), r.place, !showOwner && r.groups?.name].filter(Boolean).map(esc).join(' · ');
  // i due massimi del giro sulla scala della piega (firma dell'identità, leanStrip in ui.js)
  // riga da tabella: titolo e data, poi i due massimi ai lati della scala della piega
  const L = r.max_lean_left || 0, R = r.max_lean_right || 0, lean = Math.max(L, R, r.max_lean || 0);
  const info = [`${fmtKm(r.distance_m)} km`, fmtDur(r.duration_s), r.curves ? `${fmtInt(r.curves)} curve` : '', r.score != null ? `voto ${fmt1(r.score)}` : '', L || R ? '' : `piega ${fmtInt(lean)}°`, extra].filter(Boolean).join(' · ');
  return `<a class="item ride" href="#/giro/${r.id}"><div class="grow"><div class="rt"><span class="t">${esc(r.title)}${r.visibility === 'public' ? ' <span class="pill">Pubblico</span>' : ''}</span></div><div class="s">${sub}</div><div class="s">${info}</div>${L || R ? `<div class="rl" role="img" aria-label="Piega massima ${fmtInt(L)}° a sinistra, ${fmtInt(R)}° a destra"><b class="l">${fmtInt(L)}°</b>${leanStrip(L, R)}<b class="r">${fmtInt(R)}°</b></div>` : ''}</div></a>`;
}

export const rideTabs = on => `<div class="seg" role="tablist">${[['elenco', 'Elenco', ''], ['mappa', 'Mappa', '/mappa'], ['riepilogo', 'Riepilogo', '/riepilogo']].map(([k, t, h]) => `<a role="tab" aria-selected="${k === on}" class="${k === on ? 'on' : ''}" href="#/giri${h}">${t}</a>`).join('')}</div>`;

export async function viewRides(app, { params: [tab, key] }) {
  // le viste d'insieme pesano: si caricano quando si aprono
  if (tab) { const v = await import('./diary.js'); return tab === 'mappa' ? v.viewMyMap(app) : v.viewRecap(app, key); }
  const [mine, shared, pending] = await Promise.all([api.myRides(), api.sharedWithMe().catch(() => []), api.myPending()]);
  let whose = shared.length && sessionStorage.getItem('piega_rides_tab') === 'shared' ? 'shared' : 'mine';
  app.innerHTML = `<div class="page">${topbar('Giri')}${rideTabs('elenco')}
    ${pending.length ? `<div class="banner" style="margin-top:12px">${pending.length === 1 ? '1 giro è' : pending.length + ' giri sono'} sul telefono in attesa di rete. <button class="btn sm" id="up">Carica ora</button></div>` : ''}
    ${shared.length ? `<div class="chips" role="group" aria-label="Quali giri" style="margin-top:12px">${[['mine', `I miei, ${mine.length}`], ['shared', `Condivisi con me, ${shared.length}`]].map(([k, t]) => `<button class="chip" data-w="${k}">${t}</button>`).join('')}</div>` : ''}
    ${Math.max(mine.length, shared.length) > 12 ? '<input type="search" id="find" placeholder="Cerca per titolo o luogo" aria-label="Cerca fra i giri" style="margin-top:12px">' : ''}
    <div id="ls"></div></div>${nav('rides')}`;
  // un titolo per ogni mese, con quanti giri e quanta strada
  const draw = () => {
    const q = ($('#find')?.value || '').trim().toLowerCase(), l = (whose === 'mine' ? mine : shared).filter(r => !q || `${r.title} ${r.place || ''} ${r.profiles?.display_name || ''}`.toLowerCase().includes(q)), by = new Map();
    for (const r of l) { const k = keyOf(r.started_at, true); by.set(k, [...(by.get(k) || []), r]); }
    $('#ls').innerHTML = [...by].map(([k, a]) => `<h3 class="mh"><span>${periodName(k).replace(/^./, m => m.toUpperCase())}</span>${whose === 'mine' && !q ? `<a href="#/giri/riepilogo/${k}">${a.length === 1 ? 'un giro' : a.length + ' giri'}, ${fmtInt(a.reduce((s, r) => s + r.distance_m, 0) / 1000)} km</a>` : ''}</h3><div class="list">${a.map(r => rideItem(r, { showOwner: whose !== 'mine' })).join('')}</div>`).join('') || `<p class="empty">${q ? 'Nessun giro con questo nome.' : 'Nessun giro ancora. Dalla Home premi «Inizia un giro».'}</p>`;
    $$('[data-w]').forEach(b => { b.classList.toggle('on', b.dataset.w === whose); b.setAttribute('aria-pressed', b.dataset.w === whose); });
  };
  draw();
  $$('[data-w]').forEach(b => b.onclick = () => { whose = b.dataset.w; sessionStorage.setItem('piega_rides_tab', whose); draw(); });
  if ($('#find')) $('#find').oninput = draw;
  const up = $('#up');
  if (up) up.onclick = async () => { up.disabled = true; const n = await api.uploadPending(); toast(n ? 'Caricato' : 'Ancora niente rete'); refresh(); };
}
