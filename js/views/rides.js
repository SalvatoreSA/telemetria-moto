// Giri: l'elenco dei propri e di quelli condivisi (la pagina di un giro è in ride.js).
import * as api from '../api.js';
import { $, $$, esc, toast, segNav, fmtKm, fmtDur, fmtDate, fmtInt, fmt1, curvesText, leanStrip, isComputer, emptyBox, I } from '../ui.js';
import { nav, topbar, refresh, remember, recall } from '../app.js';
import { keyOf, periodName } from '../recap.js';
import { $t } from '../i18n.js';

export function rideItem(r, { showOwner, extra = '' } = {}) {
  const sub = [showOwner && (r.profiles?.display_name || r.owner_name), fmtDate(r.started_at), r.place, !showOwner && r.groups?.name].filter(Boolean).map(esc).join(' · ');
  // riga da tabella: titolo e data, poi i due massimi del giro ai lati della scala della piega (firma dell'identità, leanStrip in ui.js)
  const L = r.max_lean_left || 0, R = r.max_lean_right || 0, lean = Math.max(L, R, r.max_lean || 0);
  const info = [`${fmtKm(r.distance_m)} km`, fmtDur(r.duration_s), r.curves ? curvesText(r.curves) : '', r.score != null ? $t`voto ${fmt1(r.score)}` : '', L || R ? '' : $t`piega ${fmtInt(lean)}°`, extra].filter(Boolean).join(' · ');
  return `<a class="item ride" href="#/giro/${r.id}"><div class="grow"><div class="t">${esc(r.title)}${r.pending ? ` <span class="pill">${$t('Sul telefono')}</span>` : r.visibility === 'public' ? ` <span class="pill">${$t('Pubblico')}</span>` : ''}</div><div class="s">${sub}</div><div class="s">${info}</div>${L || R ? `<div class="rl" role="img" aria-label="${$t`Piega massima ${fmtInt(L)}° a sinistra, ${fmtInt(R)}° a destra`}"><b class="l">${fmtInt(L)}°</b>${leanStrip(L, R)}<b class="r">${fmtInt(R)}°</b></div>` : ''}</div></a>`;
}

// testata di Giri: la stessa nelle tre viste, col comando per farne uno (dal telefono)
export const newRide = () => (isComputer() ? `<a class="btn" href="#/registra">${$t('Come si registra')}</a>` : `<a class="btn primary go" href="#/registra"><span>${$t('Inizia un giro')}</span>${I.go}</a>`);
export const ridesTop = on => topbar($t('Giri'), '', {
  acts: isComputer() ? '' : `<a class="btn sm" href="#/registra">${I.plus} ${$t('Nuovo giro')}</a>`,
  tabs: segNav($t('Giri'), on, [['elenco', $t('Elenco'), '#/giri'], ['mappa', $t('Mappa'), '#/giri/mappa'], ['riepilogo', $t('Riepilogo'), '#/giri/riepilogo']]),
});

export async function viewRides(app, { params: [tab, key] }) {
  // le viste d'insieme pesano: si caricano quando si aprono
  if (tab) { const v = await import('./diary.js'); return tab === 'mappa' ? v.viewMyMap(app) : v.viewRecap(app, key); }
  let why = null;
  const [got, shared, pending] = await Promise.all([api.myRides().catch(e => { why = e; return []; }), api.soon(api.sharedWithMe(), []), api.myPending()]);
  if (why && !pending.length) throw why;
  const mine = api.withPending(got, pending);
  let whose = shared.length && sessionStorage.getItem('piega_rides_tab') === 'shared' ? 'shared' : 'mine';
  app.innerHTML = `<div class="page">${ridesTop('elenco')}
    ${pending.length ? `<div class="banner">${pending.length === 1 ? $t('Un giro è sul telefono, in attesa di rete.') : $t`${pending.length} giri sono sul telefono, in attesa di rete.`}<span class="row"><button class="btn sm" id="up">${$t('Carica ora')}</button></span></div>` : ''}
    ${shared.length ? `<div class="chips" role="group" aria-label="${$t('Quali giri')}">${[['mine', $t`I miei, ${mine.length}`], ['shared', $t`Condivisi con me, ${shared.length}`]].map(([k, t]) => `<button class="chip" data-w="${k}">${t}</button>`).join('')}</div>` : ''}
    ${Math.max(mine.length, shared.length) > 12 ? `<input type="search" id="find" placeholder="${$t('Cerca per titolo o luogo')}" aria-label="${$t('Cerca fra i giri')}">` : ''}
    <div id="ls"></div></div>${nav('rides')}`;
  if ($('#find')) $('#find').value = recall('q', '');
  // un titolo per ogni mese, con quanti giri e quanta strada
  const draw = () => {
    const q = ($('#find')?.value || '').trim().toLowerCase(), l = (whose === 'mine' ? mine : shared).filter(r => !q || `${r.title} ${r.place || ''} ${r.profiles?.display_name || ''}`.toLowerCase().includes(q)), by = new Map();
    for (const r of l) { const k = keyOf(r.started_at, true); by.set(k, [...(by.get(k) || []), r]); }
    $('#ls').innerHTML = [...by].map(([k, a]) => `<h3 class="mh"><span>${periodName(k).replace(/^./, m => m.toUpperCase())}</span>${whose === 'mine' && !q ? `<a href="#/giri/riepilogo/${k}">${a.length === 1 ? $t('un giro') : a.length + $t(' giri')}, ${fmtInt(a.reduce((s, r) => s + r.distance_m, 0) / 1000)} km</a>` : ''}</h3><div class="list">${a.map(r => rideItem(r, { showOwner: whose !== 'mine' })).join('')}</div>`).join('') || (q ? emptyBox($t('Nessun giro con questo nome o in questo luogo.')) : emptyBox($t('Nessun giro ancora. Qui trovi ogni giro che fai: strada, curve, piega e voto.'), newRide()));
    $$('[data-w]').forEach(b => { b.classList.toggle('on', b.dataset.w === whose); b.setAttribute('aria-pressed', b.dataset.w === whose); });
  };
  draw();
  $$('[data-w]').forEach(b => b.onclick = () => { whose = b.dataset.w; sessionStorage.setItem('piega_rides_tab', whose); draw(); });
  if ($('#find')) $('#find').oninput = e => { remember('q', e.target.value); draw(); };
  const up = $('#up');
  if (up) up.onclick = async () => { up.disabled = true; const n = await api.uploadPending(); toast(n ? $t('Caricato') : $t('Ancora niente rete')); refresh(); };
}
