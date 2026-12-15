// Home, accesso, avvisi, impostazioni, allarme, segui un amico.
import * as api from '../api.js';
import { me, sb } from '../api.js';
import { $, $$, esc, go, toast, confirmBox, promptBox, share, fmtKm, fmtDate, fmtInt, ago, I, LOGO } from '../ui.js';
import { nav, topbar, afterLogin, setUnread } from '../app.js';
import { rideItem } from './rides.js';
import { crashAlarm } from './record.js';
import { loadCalibration, saveCalibration } from '../recorder.js';
import { makeMap, dotIcon } from '../map.js';
import { idb } from '../idb.js';

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export async function viewHome(app) {
  const [rides, active, invites, pending] = await Promise.all([
    api.myRides().catch(() => []), api.activeSessions().catch(() => []), api.myInvites().catch(() => []), idb.allPending(),
  ]);
  const total = rides.reduce((s, r) => s + r.distance_m, 0);
  const maxLean = Math.max(0, ...rides.map(r => Math.max(r.max_lean_left, r.max_lean_right)));
  app.innerHTML = `<div class="page">
    <div class="top"><div class="brand">${LOGO}<b>Piega</b></div><a class="btn icon ghost" href="#/impostazioni" aria-label="Impostazioni">${I.gear}</a></div>
    ${!standalone() ? `<p class="banner info">${isIOS ? 'Per le notifiche e per usarla a tutto schermo, aggiungi Piega alla Home: tocca Condividi in Safari, poi «Aggiungi alla schermata Home».' : 'Installa Piega sul telefono: dal menu del browser scegli «Installa app» o «Aggiungi a schermata Home».'}</p>` : ''}
    ${invites.map(i => `<div class="banner" style="margin-top:8px">${esc(i.profiles?.display_name || 'Qualcuno')} ti ha invitato nel gruppo <b>${esc(i.groups?.name)}</b>. <span class="row" style="margin-top:8px"><button class="btn sm primary" data-acc="${i.id}">Entra</button><button class="btn sm" data-dec="${i.id}">No, grazie</button></span></div>`).join('')}
    ${active.map(s => `<a class="item" href="#/uscita/${s.id}" style="margin-top:8px;border-color:var(--accent)"><div class="grow"><span class="pill live">Uscita in corso</span><div class="t" style="margin-top:4px">${esc(s.name)}</div><div class="s">${esc(s.groups?.name)} · iniziata ${ago(s.started_at)}</div></div><span class="btn sm primary" data-rec="${s.id}">Unisciti</span></a>`).join('')}
    <div class="hero" style="margin-top:12px">
      <p class="muted" style="margin:0">Ciao ${esc(me.profile?.display_name || '')}</p>
      <div class="big">${rides.length ? `${fmtKm(total)} km` : 'Pronto?'}</div>
      <p class="muted" style="margin:4px 0 16px">${rides.length ? `${rides.length} ${rides.length === 1 ? 'giro' : 'giri'} · piega massima ${fmtInt(maxLean)}°` : 'Fissa il telefono al manubrio e registra il primo giro.'}</p>
      <a class="btn primary go" href="#/registra">Inizia un giro</a>
    </div>
    ${pending.length ? `<p class="banner" style="margin-top:12px">${pending.length} ${pending.length === 1 ? 'giro da caricare' : 'giri da caricare'}: partono da soli appena c'è rete.</p>` : ''}
    <h3>Ultimi giri</h3>
    <div class="list">${rides.length ? rides.slice(0, 5).map(r => rideItem(r)).join('') : '<p class="empty">Ancora nessun giro.</p>'}</div>
    ${rides.length > 5 ? '<a class="btn block ghost" href="#/giri" style="margin-top:8px">Tutti i giri</a>' : ''}
  </div>${nav('home')}`;
  $$('[data-rec]').forEach(b => b.onclick = e => { e.preventDefault(); go('#/registra/' + b.dataset.rec); });
  $$('[data-acc]').forEach(b => b.onclick = async () => { try { const g = await api.answerInvite(b.dataset.acc, true); toast('Sei nel gruppo'); go('#/gruppo/' + g); } catch (e) { toast(api.errText(e)); } });
  $$('[data-dec]').forEach(b => b.onclick = async () => { await api.answerInvite(b.dataset.dec, false).catch(() => {}); viewHome(app); });
}

export async function viewAuth(app) {
  if (me.id) return go('#/');
  let mode = 'login';
  const draw = () => {
    app.innerHTML = `<div class="auth">
      <div class="logo">${LOGO}</div><h1>Piega</h1>
      <p class="muted">Telemetria per moto: velocità, piega e forze G dal tuo telefono. Giri da soli o in gruppo.</p>
      <div class="seg" style="margin:20px 0 14px"><button data-m="login" class="${mode === 'login' ? 'on' : ''}">Accedi</button><button data-m="signup" class="${mode === 'signup' ? 'on' : ''}">Crea account</button></div>
      <form id="af" class="stack">
        <label class="f">Nome utente<input type="text" id="u" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></label>
        ${mode === 'signup' ? '<label class="f">Nome visibile agli altri<input type="text" id="dn" maxlength="40" placeholder="Come ti chiamano in gruppo"></label>' : ''}
        <label class="f">Password<input type="password" id="p" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" minlength="6" required></label>
        ${mode === 'signup' ? '<p class="small muted" style="margin:0">Niente email: ricordati la password. Se la perdi, chi ha creato un tuo gruppo può impostartene una nuova.</p>' : ''}
        <p class="err small" id="ae" role="alert"></p>
        <button class="btn primary go">${mode === 'login' ? 'Accedi' : 'Crea account'}</button>
      </form></div>`;
    $$('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); });
    $('#af').onsubmit = async e => {
      e.preventDefault();
      const u = $('#u').value.trim(), p = $('#p').value, btn = e.target.querySelector('button.primary');
      btn.disabled = true; $('#ae').textContent = '';
      try {
        if (mode === 'login') await api.signIn(u, p);
        else await api.signUp(u, p, $('#dn').value.trim());
        afterLogin();
      } catch (er) { $('#ae').textContent = api.errText(er); btn.disabled = false; }
    };
  };
  draw();
}

export async function viewNotifications(app) {
  const [list, invites] = await Promise.all([api.notifications(), api.myInvites().catch(() => [])]);
  app.innerHTML = `<div class="page">${topbar('Avvisi')}
    ${invites.length ? `<h3>Inviti</h3><div class="list">${invites.map(i => `<div class="item"><div class="grow"><div class="t">${esc(i.groups?.name)}</div><div class="s">da ${esc(i.profiles?.display_name || '?')} · ${ago(i.created_at)}</div></div><button class="btn sm primary" data-acc="${i.id}">Entra</button><button class="btn sm" data-dec="${i.id}">No</button></div>`).join('')}</div>` : ''}
    <h3>Notifiche</h3>
    <div class="list">${list.length ? list.map(n => `<a class="item" href="${esc(n.url || '#/notifiche')}" style="${n.read ? '' : 'border-color:var(--accent)'}"><div class="grow"><div class="t">${esc(n.title)}</div><div class="s" style="white-space:normal">${esc(n.body)}</div><div class="s">${ago(n.created_at)}</div></div></a>`).join('') : '<p class="empty">Nessuna notifica.</p>'}</div>
  </div>${nav('bell')}`;
  $$('[data-acc]').forEach(b => b.onclick = async () => { try { const g = await api.answerInvite(b.dataset.acc, true); toast('Sei nel gruppo'); go('#/gruppo/' + g); } catch (e) { toast(api.errText(e)); } });
  $$('[data-dec]').forEach(b => b.onclick = async () => { await api.answerInvite(b.dataset.dec, false).catch(() => {}); viewNotifications(app); });
  api.markRead().then(() => setUnread(0));
}

export async function viewSettings(app) {
  const cal = loadCalibration();
  const ps = await api.pushState().catch(() => 'unsupported');
  app.innerHTML = `<div class="page">${topbar('Impostazioni', '#/')}
    <h3>Profilo</h3>
    <div class="card stack"><div><div class="small muted">Nome utente</div><b>@${esc(me.profile?.username)}</b></div>
      <label class="f">Nome visibile<input type="text" id="dn" maxlength="40" value="${esc(me.profile?.display_name)}"></label>
      <button class="btn" id="saveDn">Salva nome</button>
      <button class="btn" id="pw">Cambia password</button></div>
    <h3>Notifiche</h3>
    <div class="card stack">
      <p style="margin:0">Inviti, uscite di gruppo, giri condivisi e soprattutto <b>allarmi di caduta</b> dei compagni.</p>
      ${ps === 'unsupported' ? `<p class="banner">${isIOS && !standalone() ? 'Su iPhone le notifiche funzionano solo dopo aver aggiunto Piega alla schermata Home (Condividi → Aggiungi alla schermata Home) e averla aperta da lì.' : 'Questo browser non supporta le notifiche push.'}</p>`
        : ps === 'denied' ? '<p class="banner">Hai bloccato le notifiche: riattivale dalle impostazioni del browser per questo sito.</p>'
        : `<button class="btn ${ps === 'on' ? '' : 'primary'}" id="push">${ps === 'on' ? 'Notifiche attive: disattiva' : 'Attiva le notifiche'}</button>`}
    </div>
    <h3>Sensori</h3>
    <div class="card stack">
      <p style="margin:0" class="small">${cal ? `Calibrato il ${new Date(cal.at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}. ${cal.signs && (cal.signs.yaw || cal.signs.roll) ? 'L\'orientamento dei sensori è già stato appreso.' : 'L\'orientamento dei sensori si impara da solo nei primi minuti di guida.'}` : 'Non ancora calibrato: lo fai prima di partire.'}</p>
      ${cal ? '<button class="btn" id="resetSigns">Azzera l\'orientamento appreso</button><p class="small muted" style="margin:0">Fallo se cambi telefono o supporto e destra/sinistra risultano invertite.</p>' : ''}
      <button class="btn" id="testAlarm">Prova l'allarme caduta</button>
    </div>
    <h3>Account</h3>
    <div class="stack"><button class="btn danger" id="out">Esci</button></div>
    <p class="small muted" style="margin-top:24px">Piega · mappe © OpenStreetMap, © CARTO.</p>
  </div>${nav('home')}`;
  $('#saveDn').onclick = async () => { const v = $('#dn').value.trim(); if (!v) return; await api.updateProfile(v.slice(0, 40)); toast('Nome salvato'); };
  $('#pw').onclick = async () => {
    const p = await promptBox('Nuova password (almeno 6 caratteri)', { type: 'password' });
    if (!p) return; if (p.length < 6) return toast('Almeno 6 caratteri.');
    try { await api.changePassword(p); toast('Password cambiata'); } catch (e) { toast(api.errText(e)); }
  };
  const pb = $('#push');
  if (pb) pb.onclick = async () => {
    pb.disabled = true;
    try { if (ps === 'on') { await api.unsubscribePush(); toast('Notifiche disattivate'); } else { await api.subscribePush(); toast('Notifiche attive'); } }
    catch (e) { toast(api.errText(e)); }
    viewSettings(app);
  };
  const rs = $('#resetSigns');
  if (rs) rs.onclick = () => { const c = loadCalibration(); c.signs = null; saveCalibration(c); toast('Orientamento azzerato'); viewSettings(app); };
  $('#testAlarm').onclick = () => crashAlarm({ test: true });
  $('#out').onclick = async () => { if (await confirmBox('Uscire dall\'account su questo telefono?', 'Esci')) { await api.signOut(); go('#/accedi'); } };
}

export async function viewAlert(app, { params: [id] }) {
  const a = await api.getAlert(id);
  if (!a) { app.innerHTML = `<div class="page">${topbar('Allarme', '#/notifiche')}<p class="empty">Allarme non trovato.</p></div>${nav('bell')}`; return; }
  const own = a.user_id === me.id, open = a.status === 'sent';
  const name = a.profiles?.display_name || 'Un compagno';
  app.innerHTML = `<div class="page">${topbar(open ? 'Possibile caduta' : 'Allarme chiuso', '#/notifiche')}
    <div class="card" style="border-color:${open ? 'var(--bad)' : 'var(--line)'}"><h2>${esc(name)}</h2><p class="muted">${fmtDate(a.created_at)} · ${ago(a.created_at)}</p>
    <p>${open ? `Il telefono di ${esc(name)} ha rilevato un urto e nessuno ha annullato l'allarme entro 30 secondi.` : `${esc(name)} ha segnalato di stare bene, o qualcuno ha chiuso l'allarme.`}</p></div>
    ${a.lat != null ? `<div class="map" id="map" style="margin-top:12px"></div><div class="row" style="margin-top:10px"><a class="btn primary grow" href="https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lon}" target="_blank" rel="noopener">${I.pin} Portami lì</a>${a.follow_token ? `<a class="btn grow" href="#/segui/${a.follow_token}">Posizione live</a>` : ''}</div>` : '<p class="banner">Posizione non disponibile.</p>'}
    ${a.session_id ? `<a class="btn block" href="#/uscita/${a.session_id}" style="margin-top:8px">Apri l'uscita di gruppo</a>` : ''}
    ${open ? `<button class="btn block" id="res" style="margin-top:8px">${own ? 'Sto bene: chiudi l\'allarme' : 'L\'ho raggiunto: chiudi l\'allarme'}</button>` : ''}
    <p class="small muted" style="margin-top:14px">In caso di emergenza chiama il 112.</p>
  </div>${nav('bell')}`;
  let map = null;
  if (a.lat != null) {
    map = makeMap($('#map')); map.setView([a.lat, a.lon], 15);
    L.marker([a.lat, a.lon], { icon: dotIcon('#ff6b6b', esc(name)) }).addTo(map);
  }
  const r = $('#res');
  if (r) r.onclick = async () => { await api.resolveAlert(id, own); toast('Allarme chiuso'); viewAlert(app, { params: [id] }); };
  return () => map && map.remove();
}

export async function viewFollow(app, { params: [token] }) {
  app.innerHTML = `<div class="page">${topbar('Posizione live', me.id ? '#/' : null)}<p class="muted small" id="st">Carico…</p><div class="map" id="map" style="height:62vh"></div>
    <div class="row" style="margin-top:10px"><a class="btn grow" id="nav" target="_blank" rel="noopener" hidden>${I.pin} Portami lì</a></div></div>${me.id ? nav('home') : ''}`;
  const map = makeMap($('#map')); map.setView([42.5, 12.5], 6);
  let mk = null, first = true;
  const load = async () => {
    const p = await api.followPosition(token).catch(() => null);
    if (!p) { $('#st').textContent = 'Link non valido o condivisione finita.'; return; }
    const stale = (Date.now() - new Date(p.updated_at)) / 1000 > 120;
    $('#st').innerHTML = `<b>${esc(p.display_name)}</b> · ${p.active ? `${fmtInt(p.speed || 0)} km/h · aggiornato ${ago(p.updated_at)}${stale ? ' (segnale perso?)' : ''}` : 'ha finito il giro'}`;
    const ll = [p.lat, p.lon];
    if (!mk) mk = L.marker(ll, { icon: dotIcon('#ff5a1f', esc(p.display_name)) }).addTo(map); else mk.setLatLng(ll);
    if (first) { map.setView(ll, 14); first = false; }
    const n = $('#nav'); n.hidden = false; n.href = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
  };
  load();
  const t = setInterval(load, 10000);
  return () => { clearInterval(t); map.remove(); };
}
