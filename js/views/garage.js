// Garage: le moto, i chilometri che crescono da soli coi giri registrati, le scadenze.
import * as api from '../api.js';
import { $, $$, esc, toast, sheet, confirmBox, fmtInt, fmtDate, I, emptyBox, fmtDay } from '../ui.js';
import { nav, topbar, refresh } from '../app.js';
import { serviceState } from '../garage.js';
import { KINDS, COLORS, DEFAULT_LOOK, bikeIcon, kindName, lookOf } from '../bikes.js';
import { $t } from '../i18n.js';

// Scadenze proposte: valori tipici, da correggere col libretto della propria moto.
const PRESETS = [
  [$t('Tagliando (olio e filtro)'), 10000, 12], [$t('Gomme'), 8000, null], [$t('Catena: pulisci e ingrassa'), 700, null],
  [$t('Catena, corona e pignone'), 25000, null], [$t('Liquido freni'), null, 24], [$t('Pastiglie freni'), 15000, null], [$t('Revisione'), null, 24], [$t('Assicurazione'), null, 12],
];
const km = v => fmtInt(v) + ' km';
const parseKm = v => { const n = parseFloat(String(v).replace(/[.\s]/g, '').replace(',', '.')); return isFinite(n) ? n : null; };

export async function viewGarage(app) {
  const list = await api.garage();
  app.innerHTML = `<div class="page${list.length > 1 ? '' : ' narrow'}">${topbar($t('Garage'), '#/')}
    ${list.length ? '<div class="bikes">' + list.map(b => `<section class="bike" data-bike="${b.id}">
      <div class="bhead"><button class="blook" data-look aria-label="${$t`Cambia tipo e colore di ${esc(b.name)}`}">${bikeIcon(b, { w: 112 })}</button><h2>${esc(b.name)}</h2>
        <button class="btn icon ghost" data-edit aria-label="${$t`Modifica ${esc(b.name)}`}">${I.more}</button></div>
      <button class="odo" data-odo aria-label="${$t('Correggi il contachilometri')}"><b>${fmtInt(b.km)}</b><span>km <u>${$t('correggi')}</u></span></button>
      <p class="small muted">${[kindName(b.kind), ...(b.rides ? [b.rides === 1 ? $t('1 giro con Piega') : $t`${b.rides} giri con Piega`, km(b.rides_m / 1000), $t`ultimo ${fmtDay(b.last_ride)}`] : [$t('ancora nessun giro con Piega')]), ...(b.max_lean_left || b.max_lean_right ? [$t`piega max ${fmtInt(b.max_lean_left)}° sx, ${fmtInt(b.max_lean_right)}° dx`] : [])].map(t => `<span class="nob">${t}</span>`).join(' · ')}</p>
      <div class="svcs">${b.services.map(s => { const st = serviceState(s, +b.km); return `<button class="svc ${st.level}" data-svc="${s.id}"><span class="t">${esc(s.name)}</span><span class="d">${st.txt.join(' · ')}</span><i style="--u:${Math.max(0.01, Math.min(1, st.used)).toFixed(3)}"></i></button>`; }).join('')}</div>
      <button class="btn sm" data-add>${I.plus} ${$t('Aggiungi una scadenza')}</button></section>`).join('') + '</div>'
    : emptyBox($t('Aggiungi la tua moto: i chilometri crescono da soli a ogni giro registrato, e Piega ti avvisa quando si avvicinano tagliando, gomme e catena.'))}
    ${list.length ? `<button class="btn block" id="newBike">${$t`Aggiungi un'altra moto`}</button>` : `<button class="btn primary go" id="newBike"><span>${$t('Aggiungi la moto')}</span>${I.plus}</button>`}
    ${list.length ? `<p class="note small">${$t('I chilometri contano solo i giri registrati con Piega: se hai fatto strada senza, correggi il numero e si riparte da lì. Il garage lo vedi solo tu; chi guarda un tuo giro in 3D vede tipo e colore della moto.')}</p>` : ''}
  </div>${nav('garage')}`;
  $('#newBike').onclick = () => bikeSheet(null, list.length);
  $$('[data-bike]').forEach(el => {
    const b = list.find(x => x.id === el.dataset.bike), q = s => el.querySelector(s);
    q('[data-edit]').onclick = q('[data-look]').onclick = () => bikeSheet(b);
    q('[data-odo]').onclick = () => odoSheet(b);
    q('[data-add]').onclick = () => svcSheet(b, null);
    el.querySelectorAll('[data-svc]').forEach(x => x.onclick = () => svcSheet(b, b.services.find(s => s.id === x.dataset.svc)));
  });
}

let working = false;                     // un doppio tocco su «Salva» non deve salvare due volte
const run = async (fn, close, msg) => {
  if (working) return; working = true;
  try { await fn(); close(); toast(msg); refresh(); } catch (e) { toast(api.errText(e)); } finally { working = false; }
};

// Larghezze di gomma posteriore più comuni (mm): il primo numero sul fianco
const TYRES = [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 240];
function bikeSheet(b, others = 0) {
  let look = b ? lookOf(b) : { ...DEFAULT_LOOK }, made = null;        // made: moto già inserita, se si è fermato il resto
  sheet(`<form id="bf" class="stack"><h2>${b ? $t('Modifica la moto') : $t('La tua moto')}</h2>
    <label class="f">${$t('Nome')}<input type="text" id="bn" maxlength="60" required value="${esc(b?.name || '')}" placeholder="${$t('Per esempio CBR 600RR')}"></label>
    <div class="f grp" role="radiogroup" aria-label="${$t('Che tipo è')}">${$t('Che tipo è')}<div class="kinds" id="bt"></div></div>
    <div class="f grp" role="radiogroup" aria-label="${$t('Colore')}">${$t('Colore')}<div class="swatches" id="bc">${COLORS.map(([c, n]) => `<button type="button" role="radio" data-c="${c}" aria-label="${n}" title="${n}" style="--c:${c}"></button>`).join('')}</div></div>
    <p class="small muted">${$t('Nel replay 3D e nei video vedi una moto di questo tipo e colore, non la copia esatta del modello.')}</p>
    <label class="f">${$t('Gomma dietro')}<select id="bw"><option value="">${$t('Non lo so')}</option>${[...new Set([...TYRES, ...(b?.tyre_w ? [b.tyre_w] : [])])].sort((x, y) => x - y).map(w => `<option value="${w}" ${w === b?.tyre_w ? 'selected' : ''}>${w} mm</option>`).join('')}</select><span class="small muted">${$t('È il primo numero sul fianco, per esempio 180 in 180/55. Serve a stimare quanto bordo ti resta.')}</span></label>
    ${b ? '' : `<label class="f">${$t('Chilometri di adesso')}<input type="text" id="bk" inputmode="numeric" placeholder="${$t('Quelli sul contachilometri')}" required></label>
    ${others ? '' : `<label class="check"><input type="checkbox" id="bp" checked><span><b>${$t('I giri già registrati sono suoi')}</b><span class="small muted">${$t('Li collego a questa moto. Il contachilometri resta quello che hai scritto.')}</span></span></label>`}`}
    <div class="row end"><button type="button" class="btn grow" data-close>${$t('Annulla')}</button><button class="btn primary grow">${$t('Salva')}</button></div>
    ${b ? `<button type="button" class="btn ghost danger" id="bd">${I.trash} ${$t('Elimina la moto')}</button>` : ''}</form>`, (el, close) => {
    const q = s => el.querySelector(s);
    const draw = () => {
      q('#bt').innerHTML = KINDS.map(([k, n]) => `<button type="button" role="radio" aria-checked="${k === look.kind}" data-k="${k}">${bikeIcon({ kind: k, color: look.color }, { w: 76 })}<span>${n}</span></button>`).join('');
      el.querySelectorAll('[data-c]').forEach(x => x.setAttribute('aria-checked', x.dataset.c === look.color));
    };
    draw();
    q('#bt').onclick = e => { const x = e.target.closest('[data-k]'); if (x) { look = { ...look, kind: x.dataset.k }; draw(); q(`[data-k=${look.kind}]`).focus({ preventScroll: true }); } };
    q('#bc').onclick = e => { const x = e.target.closest('[data-c]'); if (x) { look = { ...look, color: x.dataset.c }; draw(); } };
    q('#bf').onsubmit = e => {
      e.preventDefault();
      const name = q('#bn').value.trim(), row = { name, ...look, tyre_w: +q('#bw').value || null };
      if (!name) return;
      if (b) return run(() => api.updateBike(b.id, row), close, $t('Salvato'));
      const k = parseKm(q('#bk').value);
      if (k == null || k < 0 || k > 999999) return toast($t('Scrivi i chilometri, per esempio 12500.'));
      run(async () => { if (made) await api.updateBike(made, { ...row, odo_km: k }); else made = await api.addBike({ ...row, odo_km: k }); if (q('#bp')?.checked) await api.linkRides(made); }, close, $t('Moto aggiunta'));
    };
    if (b) q('#bd').onclick = async () => {
      close();
      if (!(await confirmBox($t`Eliminare ${b.name}? Si perdono contachilometri e scadenze, i giri restano.`, $t('Elimina'), true))) return;
      run(() => api.deleteBike(b.id), () => {}, $t('Moto eliminata'));
    };
  });
}

function odoSheet(b) {
  sheet(`<form id="of" class="stack"><h2>${$t('Contachilometri')}</h2><label class="f">${$t`Chilometri di adesso, ${esc(b.name)}`}<input type="text" id="ok" inputmode="numeric" value="${Math.round(b.km)}"></label>
    <div class="row end"><button type="button" class="btn grow" data-close>${$t('Annulla')}</button><button class="btn primary grow">${$t('Salva')}</button></div></form>`, (el, close) => {
    el.querySelector('#of').onsubmit = e => {
      e.preventDefault();
      const k = parseKm(el.querySelector('#ok').value);
      if (k == null || k < 0 || k > 999999) return toast($t('Scrivi i chilometri, per esempio 12500.'));
      run(() => api.updateBike(b.id, { odo_km: k, odo_at: new Date().toISOString() }), close, $t('Contachilometri corretto'));
    };
  });
}

const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function svcSheet(b, s) {
  sheet(`<form id="sf" class="stack"><h2>${s ? esc(s.name) : $t('Nuova scadenza')}</h2>
    ${s ? `<button type="button" class="btn primary" id="done">${$t`Fatta oggi a ${km(b.km)}`}</button>` : `<div class="chips">${PRESETS.map(([n], k) => `<button type="button" class="chip" data-p="${k}">${esc(n)}</button>`).join('')}</div>`}
    <label class="f">${$t('Cosa')}<input type="text" id="n" maxlength="60" required value="${esc(s?.name || '')}"></label>
    <div class="pair"><label class="f">${$t('Ogni (km)')}<input type="text" id="k" inputmode="numeric" value="${s?.every_km || ''}"></label><label class="f">${$t('Ogni (mesi)')}<input type="text" id="m" inputmode="numeric" value="${s?.every_months || ''}"></label></div>
    <div class="pair"><label class="f">${$t('Ultima volta a (km)')}<input type="text" id="lk" inputmode="numeric" value="${Math.round(s ? s.last_km : b.km)}"></label><label class="f">${$t('Il')}<input type="date" id="lo" value="${s ? s.last_on : isoDay()}"></label></div>
    ${s ? '' : `<p class="small muted">${$t('Gli intervalli proposti sono indicativi: vale quello che dice il libretto della tua moto.')}</p>`}
    <div class="row end"><button type="button" class="btn grow" data-close>${$t('Annulla')}</button><button class="btn ${s ? '' : 'primary'} grow">${$t('Salva')}</button></div>
    ${s ? `<button type="button" class="btn ghost danger" id="del">${I.trash} ${$t('Elimina')}</button>` : ''}</form>`, (el, close) => {
    const q = x => el.querySelector(x);
    el.querySelectorAll('[data-p]').forEach(p => p.onclick = () => { const [n, k, m] = PRESETS[+p.dataset.p]; q('#n').value = n; q('#k').value = k || ''; q('#m').value = m || ''; });
    q('#sf').onsubmit = e => {
      e.preventDefault();
      const k = parseKm(q('#k').value), m = parseKm(q('#m').value);
      if (!k && !m) return toast($t('Scrivi ogni quanti chilometri o ogni quanti mesi.'));
      if (k && (k < 100 || k > 200000)) return toast($t('I chilometri vanno da 100 a 200.000.'));
      if (m && (m < 1 || m > 120)) return toast($t('I mesi vanno da 1 a 120.'));
      const row = { name: q('#n').value.trim(), every_km: k ? Math.round(k) : null, every_months: m ? Math.round(m) : null, last_km: parseKm(q('#lk').value) || 0, last_on: q('#lo').value || isoDay() };
      if (!row.name) return;
      run(() => api.saveService(b.id, s?.id || null, row), close, $t('Salvato'));
    };
    if (!s) return;
    q('#done').onclick = () => run(() => api.saveService(b.id, s.id, { last_km: Math.round(b.km), last_on: isoDay() }), close, $t('Fatto: si riparte da adesso'));
    q('#del').onclick = () => run(() => api.deleteService(s.id), close, $t('Eliminata'));
  });
}
