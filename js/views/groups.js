// Gruppi, inviti, uscite di gruppo con posizione live e replay.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, sheet, confirmBox, promptBox, share, fmtKm, fmtDur, fmtDate, fmtInt, fmt1, ago, staleText, I, setRow, isComputer, emptyBox, waitBox, fmtTime } from '../ui.js';
import { nav, topbar, refresh, goBack } from '../app.js';
import { rideItem } from './rides.js';
import { decode } from '../track.js';
import { makeMap, dotIcon, spreadLabels, RIDER_COLORS } from '../map.js';
import { Radio, radioSupported, radioButton, voiceItem } from '../radio.js';
import { $t, LOCALE } from '../i18n.js';

const base = () => location.origin + location.pathname;
// un'uscita lasciata aperta si considera finita dopo 18 ore
const isOpen = s => !s.ended_at && Date.now() - new Date(s.started_at) < 18 * 3600e3;

// «Tu, Luca e Giulia»; oltre tre nomi, quanti altri
const andList = a => new Intl.ListFormat(LOCALE, { type: 'conjunction' }).format(a);
const peopleText = names => andList([$t('Tu'), ...(names.length > 3 ? [...names.slice(0, 2), $t`altri ${names.length - 2}`] : names)]);

// L'invito in un gruppo, uguale in home e negli avvisi: chi, quale gruppo, i due comandi
export const inviteBox = i => `<div class="banner">${$t`${esc(i.profiles?.display_name || $t('Qualcuno'))} ti ha invitato nel gruppo <b>${esc(i.groups?.name)}</b>.`} <span class="row"><button class="btn sm" data-acc="${i.id}">${$t('Entra')}</button><button class="btn sm ghost" data-dec="${i.id}">${$t('No, grazie')}</button></span></div>`;
export function answerInvites() {
  $$('[data-acc]').forEach(b => b.onclick = async () => { b.disabled = true; try { const g = await api.answerInvite(b.dataset.acc, true); toast($t('Sei nel gruppo')); go('#/gruppo/' + g); } catch (e) { b.disabled = false; toast(api.errText(e)); } });
  $$('[data-dec]').forEach(b => b.onclick = async () => { b.disabled = true; await api.answerInvite(b.dataset.dec, false).catch(() => {}); refresh(); });
}

export async function viewGroups(app) {
  const [groups, active] = await Promise.all([api.myGroups(), api.soon(api.activeSessions(), [])]);
  const live = new Map(active.map(s => [s.group_id, s]));
  app.innerHTML = `<div class="page narrow">${topbar($t('Gruppi'))}
    ${groups.length ? `<div class="list one">${groups.map(g => `<a class="item" href="#/gruppo/${g.id}"><div class="grow"><div class="t wrap">${esc(g.name)}</div><div class="s wrap">${esc(peopleText(g.people))}</div>${live.has(g.id) ? `<span class="pill live">${$t('Uscita in corso')}</span>` : ''}</div>${I.next}</a>`).join('')}</div>`
    : `<p class="lead">${$t`In un'uscita vi vedete sulla mappa del cruscotto, vi parlate nel casco, e se uno cade gli altri lo sanno subito. Dopo rivedete il giro tutti insieme.`}</p>`}
    <div class="row"><button class="btn ${groups.length ? '' : 'primary'} grow" id="new">${I.plus} ${$t('Nuovo gruppo')}</button><button class="btn grow" id="join">${$t('Ho un codice')}</button></div>
  </div>${nav('groups')}`;
  $('#new').onclick = async () => {
    const n = await promptBox($t('Nome del gruppo'), { placeholder: $t('Per esempio: Quelli della domenica'), ok: $t('Crea') });
    if (!n) return;
    try { const id = await api.createGroup(n.slice(0, 60)); go('#/gruppo/' + id); } catch (e) { toast(api.errText(e)); }
  };
  $('#join').onclick = async () => {
    const c = await promptBox($t('Codice del gruppo'), { placeholder: $t('Per esempio: 7F3A9C21'), ok: $t('Avanti') });
    if (c) go('#/entra/' + encodeURIComponent(c.replace(/\s/g, '').toUpperCase()));
  };
}

export async function viewJoin(app, { params: [code] }) {
  let offline = false;
  const g = await api.groupPreview(code).catch(e => { offline = api.noNet(e); return null; });
  if (!g) { app.innerHTML = `<div class="page narrow">${topbar($t('Entra in un gruppo'), '#/gruppi')}${emptyBox(offline ? $t('Manca la rete: riprova quando torna il segnale.') : $t('Codice non valido o scaduto. Fattene mandare uno nuovo da chi è nel gruppo.'))}</div>${nav('groups')}`; return; }
  const mine = (await api.myGroups()).find(x => x.id === g.id);
  if (mine) return go('#/gruppo/' + g.id, { replace: true });
  app.innerHTML = `<div class="page narrow">${topbar($t('Invito'), '#/gruppi')}
    <div class="outing"><p class="muted">${$t('Ti hanno invitato in')}</p><h2>${esc(g.name)}</h2><p class="muted">${g.members === 1 ? $t`${g.members} membro` : $t`${g.members} membri`}</p></div>
    <p>${$t('Entrando, i membri vedranno i giri che registri nelle uscite del gruppo e la tua posizione durante le uscite.')}</p>
    <button class="btn primary go" id="j"><span>${$t('Entra nel gruppo')}</span>${I.go}</button></div>${nav('groups')}`;
  $('#j').onclick = async () => {
    try { const id = await api.joinGroup(code); toast($t('Sei nel gruppo')); go('#/gruppo/' + id, { replace: true }); } catch (e) { toast(api.errText(e)); }
  };
}

export async function viewGroup(app, { params: [id] }) {
  const g = await api.getGroup(id);
  if (!g) { app.innerHTML = `<div class="page">${topbar($t('Gruppo'), '#/gruppi')}${emptyBox($t('Gruppo non trovato, o non ne fai parte.'), `<a class="btn" href="#/gruppi">${$t('I tuoi gruppi')}</a>`)}</div>${nav('groups')}`; return; }
  const [members, sessions, rides] = await Promise.all([api.groupMembers(id), api.groupSessions(id), api.groupRides(id)]);
  const owner = g.owner_id === me.id, mine = members.find(m => m.user_id === me.id), pc = isComputer();
  const active = sessions.filter(isOpen), past = sessions.filter(s => !isOpen(s)), known = new Set(sessions.map(s => s.id));
  const others = members.filter(m => m.user_id !== me.id).map(m => m.profiles?.display_name || '?'), loose = rides.filter(r => !known.has(r.session_id));
  // un'uscita passata: chi c'era e quanta strada, dai giri salvati
  const sub = s => { const l = rides.filter(r => r.session_id === s.id); return [fmtDate(l.length ? l.reduce((a, r) => (r.started_at < a ? r.started_at : a), l[0].started_at) : s.started_at), l.length ? `${fmtKm(Math.max(...l.map(r => r.distance_m)))} km` : $t('nessun giro salvato'), andList(l.map(r => (r.owner_id === me.id ? $t('tu') : r.profiles?.display_name)).filter(Boolean))].filter(Boolean).map(esc).join(' · '); };
  app.innerHTML = `<div class="page narrow">${topbar(g.name, '#/gruppi')}
    ${active.map(s => `<div class="outing"><span class="pill live">${$t('In corso')}</span><h2>${esc(s.name)}</h2><p class="muted">${$t`Iniziata ${ago(s.started_at)}.`}</p><div class="row">${pc ? '' : `<a class="btn primary grow" href="#/registra/${s.id}">${$t('Unisciti')}</a>`}<a class="btn grow ${pc ? 'primary' : ''}" href="#/uscita/${s.id}">${$t('Guarda dove sono')}</a></div></div>`).join('')}
    ${active.length ? '' : `<button class="btn primary go" id="startS"><span>${$t`Avvia un'uscita`}</span>${I.go}</button><p class="small muted">${$t('Gli altri ricevono un avviso e si uniscono con un tocco.')}</p>`}
    <h3>${$t('Uscite')}</h3>
    <div class="list one">${past.length ? past.slice(0, 20).map(s => `<a class="item" href="#/uscita/${s.id}"><div class="grow"><div class="t">${esc(s.name)}</div><div class="s wrap">${sub(s)}</div></div>${I.next}</a>`).join('') : `<p class="muted">${$t('Qui restano le uscite fatte: si rivedono sulla mappa, tutti insieme.')}</p>`}</div>
    ${loose.length ? `<h3>${$t('Altri giri')}</h3><div class="list one">${loose.slice(0, 20).map(r => rideItem(r, { showOwner: true })).join('')}</div>` : ''}
    <h3>${$t('Il gruppo')}</h3><div class="setl">
      ${setRow('people', $t('Chi c\'è'), esc(peopleText(others)))}
      ${setRow('invite', $t('Invita'), $t`Codice <b>${esc(g.invite_code)}</b>`)}
      ${owner ? setRow('ren', $t('Nome'), esc(g.name)) : mine ? setRow('reset', $t('Se perdi la password'), '', { note: mine.allow_reset ? $t('Può reimpostarla chi ha creato il gruppo') : $t('Ti serve il codice di recupero') }) : ''}
      ${owner ? setRow('del', $t('Elimina il gruppo'), '', { cls: 'bad' }) : setRow('leave', $t('Esci dal gruppo'), '', { cls: 'bad' })}</div>
  </div>${nav('groups')}`;

  const PANEL = {
    people() {
      sheet(`<h2>${esc(g.name)}</h2><div class="list one">${members.map(m => `<div class="item"><div class="grow"><div class="t wrap">${esc(m.profiles?.display_name)}${m.user_id === me.id ? $t(' (tu)') : ''}</div><div class="s">@${esc(m.profiles?.username)}${m.role === 'owner' ? $t(' · ha creato il gruppo') : ''}</div></div>${owner && m.user_id !== me.id ? `<button class="btn sm" data-menu="${m.user_id}">${$t('Gestisci')}</button>` : ''}</div>`).join('')}</div>`,
        (el, close) => el.querySelectorAll('[data-menu]').forEach(b => b.onclick = () => { close(); memberSheet(members.find(x => x.user_id === b.dataset.menu)); }));
    },
    invite() {
      sheet(`<h2>${$t('Invita')}</h2><div class="stack">
        <button class="btn primary" id="shareInv">${I.share} ${$t('Manda il link')}</button>
        <p class="muted">${$t('Oppure dai il codice: si scrive in Gruppi, «Ho un codice».')}</p><div class="code">${esc(g.invite_code)}</div>
        <form id="invF" class="stack"><label class="f">${$t('Usa già Piega? Scrivi il suo nome utente')}<input type="text" id="invU" autocomplete="off" autocapitalize="none" spellcheck="false"></label><button class="btn">${$t`Manda l'invito`}</button></form>
        ${owner ? `<button class="btn ghost" id="newCode">${$t('Cambia il codice')}</button>` : ''}</div>`, (el, close) => {
        const q = x => el.querySelector(x);
        q('#shareInv').onclick = () => share({ title: $t`Gruppo ${g.name} su Piega`, text: $t`Entra nel gruppo «${g.name}» su Piega (codice ${g.invite_code})`, url: base() + '#/entra/' + g.invite_code });
        q('#invF').onsubmit = async e => {
          e.preventDefault(); const u = q('#invU').value.trim(); if (!u) return;
          try { const p = await api.inviteUser(id, u); toast($t`Invito mandato a ${p.display_name}`); q('#invU').value = ''; } catch (er) { toast(api.errText(er)); }
        };
        if (q('#newCode')) q('#newCode').onclick = async () => { close(); if (await confirmBox($t('Cambiare il codice? I link già mandati smetteranno di funzionare.'), $t('Cambia'))) { await api.newInviteCode(id); refresh(); } };
      });
    },
    async ren() { const n = await promptBox($t('Nome del gruppo'), { value: g.name }); if (n) { await api.renameGroup(id, n.slice(0, 60)); refresh(); } },
    async del() { if (await confirmBox($t('Eliminare il gruppo? I giri restano ai loro autori, ma non saranno più condivisi col gruppo.'), $t('Elimina'), true)) { await api.deleteGroup(id); goBack('#/gruppi'); } },
    async leave() { if (await confirmBox($t('Uscire dal gruppo?'), $t('Esci'), true)) { await api.removeMember(id, me.id); goBack('#/gruppi'); } },
    reset() {
      sheet(`<h2>${$t('Se perdi la password')}</h2><label class="check"><input type="checkbox" id="allowReset" ${mine.allow_reset ? 'checked' : ''}><span><b>${$t('Chi ha creato il gruppo può reimpostarla')}</b><span class="small muted">${$t('Utile se perdi anche il codice di recupero. Attivalo solo se ti fidi: con una nuova password potrebbe entrare nel tuo account. Se lo fa, ricevi un avviso.')}</span></span></label>`, el => {
        const ar = el.querySelector('#allowReset');
        ar.onchange = async () => { try { await api.setAllowReset(id, ar.checked); toast(ar.checked ? $t('Permesso dato') : $t('Permesso tolto')); } catch (e) { ar.checked = !ar.checked; toast(api.errText(e)); } };
      }, { onClose: () => refresh() });
    },
  };
  const memberSheet = m => sheet(`<h2>${esc(m.profiles?.display_name)}</h2><div class="stack">${m.allow_reset ? `<button class="btn" id="pw">${$t('Imposta una nuova password')}</button>` : `<p class="muted">${$t('Se dimentica password e codice di recupero, puoi impostargliene una nuova solo se te lo permette dalla pagina del gruppo.')}</p>`}<button class="btn danger" id="rm">${$t('Togli dal gruppo')}</button></div>`,
    (el, close) => {
      const pw = el.querySelector('#pw');
      if (pw) pw.onclick = async () => {
        close();
        const p = await promptBox($t`Nuova password per ${m.profiles?.display_name}`, { type: 'text', ok: $t('Imposta'), note: $t('Almeno 6 caratteri. Comunicagliela tu.') });
        if (!p) return;
        if (p.length < 6) return toast($t('Almeno 6 caratteri.'));
        try { await api.resetMemberPassword(m.user_id, p); toast($t('Password cambiata')); } catch (e) { toast(api.errText(e)); }
      };
      el.querySelector('#rm').onclick = async () => { close(); if (await confirmBox($t`Togliere ${m.profiles?.display_name} dal gruppo? Cambia anche il codice d'invito: quello di prima non vale più per nessuno.`, $t('Togli'), true)) { await api.removeMember(id, m.user_id); refresh(); } };
    });
  $$('.setr[data-k]').forEach(b => b.onclick = async () => { try { await PANEL[b.dataset.k](); } catch (e) { toast(api.errText(e)); } });
  if ($('#startS')) $('#startS').onclick = async () => {
    const n = await promptBox($t('Nome dell\'uscita'), { value: $t`Uscita del ${new Date().toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' })}`, ok: $t('Avvia') });
    if (!n) return;
    try { const sid = await api.startSession(id, n.slice(0, 80)); toast($t('Uscita avviata: ho avvisato il gruppo')); go(`#/${pc ? 'uscita' : 'registra'}/${sid}`); }
    catch (e) { toast(api.errText(e)); }
  };
}

// --------------------------------------------------------------- uscita: in diretta, poi replay di tutti
export async function viewSession(app, { params: [sid] }) {
  const s = await api.getSession(sid);
  if (!s) { app.innerHTML = `<div class="page">${topbar($t('Uscita'), '#/gruppi')}${emptyBox($t('Uscita non trovata.'), `<a class="btn" href="#/gruppi">${$t('I tuoi gruppi')}</a>`)}</div>${nav('groups')}`; return; }
  const live = isOpen(s), pc = isComputer(), canTalk = live && radioSupported(), [rides, members] = await Promise.all([api.sessionRides(sid), api.groupMembers(s.group_id)]);
  const colorOf = {}; members.forEach((m, i) => { colorOf[m.user_id] = RIDER_COLORS[i % RIDER_COLORS.length]; });
  const nameOf = uid => (uid === me.id ? $t('Tu') : members.find(m => m.user_id === uid)?.profiles?.display_name || '?');
  const mine = rides.find(r => r.owner_id === me.id), both = live && rides.length > 0;
  const dot = uid => `<span class="marker-dot" style="background:${colorOf[uid] || '#fff'}"></span>`;

  app.innerHTML = `<div class="page">${topbar(s.name, '#/gruppo/' + s.group_id, { acts: live ? `<span class="pill live">${$t('In corso')}</span>` : '' })}
    <p class="sub">${esc(s.groups?.name || '')} · ${live ? $t`iniziata ${ago(s.started_at)}` : fmtDate(rides.length ? rides.reduce((a, r) => (r.started_at < a ? r.started_at : a), rides[0].started_at) : s.started_at)}</p>
    <div id="alerts"></div>
    <div class="rgrid"><div class="rcol1">
      ${both ? `<div class="seg" role="tablist" id="mode"><button role="tab" data-m="live" class="on" aria-selected="true">${$t('In diretta')}</button><button role="tab" data-m="replay" aria-selected="false">${$t('Rivedi')}</button></div>` : ''}
      <div class="map" id="map"></div><div id="ctl"></div></div>
    <div class="rcol2">
      ${live ? `<div class="row vbox" id="vbox">${pc ? '' : `<a class="btn primary grow" href="#/registra/${sid}">${$t('Unisciti')}</a>`}${canTalk ? '<button class="btn grow" id="talk"></button>' : ''}</div><div class="glist in" id="vlist"></div>` : ''}
      <div id="who" class="list one">${live ? waitBox($t('Cerco chi è in giro…')) : ''}</div>
      ${!live && rides.length > 1 ? `<button class="btn block" id="cmp">${$t('Confronta curva per curva')}</button>` : ''}
      ${live && rides.length ? `<h3>${$t('Già arrivati')}</h3><div class="list one">${rides.map(r => rideItem(r, { showOwner: true })).join('')}</div>` : ''}
      ${live ? `<button class="btn block" id="end">${$t`Chiudi l'uscita per tutti`}</button>` : ''}</div></div>
  </div>${nav('groups')}`;

  const map = makeMap($('#map'));
  map.setView([42.5, 12.5], 6);
  const layer = L.layerGroup().addTo(map);
  // turn: chi si è fermato ad aspettare la rete controlla se la pagina è ancora la sua, o se intanto si è usciti o passati all'altra vista
  let channel = null, poll = null, timer = null, turn = 0, labels = () => {}; map.on('zoomend moveend', () => labels());      // i nomi che si coprono si impilano

  // allarmi aperti di questa uscita
  const showAlerts = async () => {
    const data = await api.sessionAlerts(sid).catch(() => []), el = $('#alerts'); if (!el) return;
    el.innerHTML = data.map(a => `<a class="banner alert" href="#/allarme/${a.id}">${$t`<b>Possibile caduta: ${esc(nameOf(a.user_id))}</b>, ${ago(a.created_at)}. Tocca per vedere dov'è.`}</a>`).join('');
  };
  showAlerts();

  async function watch() {
    stopAll(); layer.clearLayers(); $('#ctl').innerHTML = '';
    const markers = {}, my = turn; labels = () => spreadLabels(map, Object.values(markers));
    const draw = rows => {
      if (my !== turn) return;
      for (const p of rows) {
        if (!p.active) { if (markers[p.user_id]) { layer.removeLayer(markers[p.user_id]); delete markers[p.user_id]; } continue; }
        const ll = [p.lat, p.lon], label = esc(nameOf(p.user_id));
        if (markers[p.user_id]) markers[p.user_id].setLatLng(ll);
        else markers[p.user_id] = L.marker(ll, { icon: dotIcon(colorOf[p.user_id] || '#fff', label) }).addTo(layer);
        markers[p.user_id]._upd = p.updated_at; markers[p.user_id]._spd = p.speed;
      }
      const list = Object.entries(markers);
      // chi non manda più la posizione resta sulla mappa sbiadito, con da quanto tace
      for (const [, m] of list) m.setOpacity(staleText(m._upd) ? 0.45 : 1);
      $('#who').innerHTML = list.length ? list.map(([uid, m]) => { const st = staleText(m._upd); return `<button class="item${st ? ' stale' : ''}" data-fly="${uid}">${dot(uid)}<div class="grow"><div class="t wrap">${esc(nameOf(uid))}</div><div class="s">${st ? `<span style="color:var(--warn)">${st}</span>` : ago(m._upd)}</div></div>${st ? '' : `<div class="k"><b>${fmtInt(m._spd || 0)}</b><span>km/h</span></div>`}</button>`; }).join('')
        : `<p class="empty">${$t('Nessuno sta registrando adesso. Chi si unisce compare qui e sulla mappa, ogni 10 secondi.')}</p>`;
      labels();
      $$('[data-fly]').forEach(b => b.onclick = () => map.flyTo(markers[b.dataset.fly].getLatLng(), 15));
      if (list.length && !draw.fitted) { map.fitBounds(L.latLngBounds(list.map(([, m]) => m.getLatLng())).pad(0.3), { maxZoom: 15 }); draw.fitted = true; labels(); }
    };
    const first = await api.sessionPositions(sid).catch(() => null);
    if (my !== turn) return;
    if (first) draw(first); else $('#who').innerHTML = `<p class="empty">${$t('Manca la rete: riprovo fra poco.')}</p>`;
    channel = api.channel('sess-' + sid, {}, ch => ch
      .on('postgres_changes', { event: '*', schema: 'public', table: 'live_positions', filter: `session_id=eq.${sid}` }, p => draw([p.new]))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts', filter: `session_id=eq.${sid}` }, () => showAlerts())
      .subscribe());
    // rete di sicurezza: rilegge ogni 15 s (chi esce dall'uscita non manda eventi con session_id)
    poll = setInterval(async () => {
      showAlerts().catch(() => {});
      const rows = await api.sessionPositions(sid).catch(() => null);
      if (!rows) return;
      const here = new Set(rows.map(r => r.user_id));
      draw(rows.concat(Object.keys(markers).filter(uid => !here.has(uid)).map(uid => ({ user_id: uid, active: false }))));
    }, 15000);
  }

  async function replay() {
    stopAll(); layer.clearLayers(); $('#who').innerHTML = '';
    if (!rides.length) { $('#who').innerHTML = `<p class="empty">${$t('Nessuno ha salvato il giro di questa uscita.')}</p>`; return; }
    $('#ctl').innerHTML = waitBox($t('Carico le tracce…')); const my = turn;
    const tracks = (await Promise.all(rides.map(r => api.readRide(r.id).catch(() => null)))).filter(Boolean).map(t => {
      const ss = decode(t.track), t0 = new Date(t.ride.started_at).getTime();
      return { ride: t.ride, s: ss.map(p => ({ ...p, T: t0 + p.t })), color: colorOf[t.ride.owner_id] || '#fff' };
    }).filter(t => t.s.length > 1);
    if (my !== turn) return;
    if (!tracks.length) { $('#ctl').innerHTML = `<p class="empty">${$t('Nessuna traccia disponibile.')}</p>`; return; }
    const T0 = Math.min(...tracks.map(t => t.s[0].T)), T1 = Math.max(...tracks.map(t => t.s[t.s.length - 1].T));
    const all = [];
    for (const t of tracks) {
      const ll = t.s.filter((_, i) => i % 5 === 0).map(p => [p.la, p.lo]);
      L.polyline(ll, { color: t.color, weight: 3, opacity: 0.45 }).addTo(layer);
      t.mk = L.marker([t.s[0].la, t.s[0].lo], { icon: dotIcon(t.color, esc(nameOf(t.ride.owner_id))) }).addTo(layer);
      t.idx = 0; all.push(...ll);
    }
    labels = () => spreadLabels(map, tracks.map(t => t.mk));
    map.fitBounds(L.latLngBounds(all), { padding: [20, 20] });
    let now = T0, playing = false, speed = 16, lastF = 0;
    $('#ctl').innerHTML = `<div class="row player"><button class="btn icon" id="pp" aria-label="${$t('Avvia')}">${I.play}</button><input type="range" id="sl" min="0" max="1000" value="0" aria-label="${$t`Momento dell'uscita`}"><select id="sp" aria-label="${$t('Velocità del replay')}"><option value="4">×4</option><option value="16" selected>×16</option><option value="64">×64</option></select></div><div class="ptime"><span id="tm"></span><span>${fmtDur((T1 - T0) / 1000)}</span></div>`;
    // chi c'era: il riepilogo del suo giro e, mentre scorre, velocità e piega in quell'istante
    $('#who').innerHTML = tracks.map(t => `<a class="item" href="#/giro/${t.ride.id}">${dot(t.ride.owner_id)}<div class="grow"><div class="t wrap">${esc(nameOf(t.ride.owner_id))}</div><div class="s">${[`${fmtKm(t.ride.distance_m)} km`, fmtDur(t.ride.duration_s), $t`piega ${fmtInt(Math.max(t.ride.max_lean_left || 0, t.ride.max_lean_right || 0))}°`, t.ride.score != null ? $t`voto ${fmt1(t.ride.score)}` : ''].filter(Boolean).join(' · ')}</div></div><div class="k"><b></b><span></span></div></a>`).join('');
    const cells = [...$('#who').children].map(e => [e.querySelector('.k b'), e.querySelector('.k span')]), day = $('#tm'), slide = $('#sl');
    const place = () => {
      tracks.forEach((t, n) => {
        let i = t.idx;
        if (t.s[i].T > now) i = 0;
        while (i < t.s.length - 1 && t.s[i + 1].T <= now) i++;
        t.idx = i;
        const a = t.s[i], b = t.s[Math.min(i + 1, t.s.length - 1)];
        const k = b.T > a.T ? Math.max(0, Math.min(1, (now - a.T) / (b.T - a.T))) : 0;
        t.mk.setLatLng([a.la + (b.la - a.la) * k, a.lo + (b.lo - a.lo) * k]);
        cells[n][0].textContent = fmtInt(a.s); cells[n][1].textContent = `km/h, ${fmtInt(Math.abs(a.l))}°`;
      });
      day.textContent = fmtDur((now - T0) / 1000) + ' · ' + fmtTime(now);
      slide.value = Math.round(((now - T0) / ((T1 - T0) || 1)) * 1000); labels();
    };
    const pp = $('#pp'), face = () => { pp.innerHTML = playing ? I.pause : I.play; pp.setAttribute('aria-label', playing ? $t('Pausa') : $t('Avvia')); };
    const frame = ts => {
      if (!playing) return;
      if (lastF) now = Math.min(T1, now + (ts - lastF) * speed);
      lastF = ts; place();
      if (now >= T1) { playing = false; face(); return; }
      timer = requestAnimationFrame(frame);
    };
    pp.onclick = () => {
      playing = !playing; face();
      if (playing) { if (now >= T1) now = T0; lastF = 0; timer = requestAnimationFrame(frame); }
    };
    slide.oninput = e => { now = T0 + (e.target.value / 1000) * (T1 - T0); tracks.forEach(t => { t.idx = 0; }); place(); };
    $('#sp').onchange = e => { speed = +e.target.value; };
    place();
  }

  function stopAll() {
    turn++; channel?.close(); channel = null; labels = () => {};
    clearInterval(poll); cancelAnimationFrame(timer);
  }
  $$('#mode button').forEach(b => b.onclick = () => {
    $$('#mode button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    b.dataset.m === 'live' ? watch() : replay();
  });
  // il confronto curva per curva è quello della pagina del giro: il mio (o il primo) contro gli altri
  if ($('#cmp')) $('#cmp').onclick = () => {
    const a = mine || rides[0], rest = rides.filter(r => r !== a).slice(0, 2);
    sessionStorage.setItem('piega_cmp', [a.id, ...rest.map(r => r.id)].join('|')); sessionStorage.setItem('piega_scheda', a.id + '|confronto'); go('#/giro/' + a.id);
  };
  // voce con chi è in giro, anche da casa: solo per chi è nel gruppo
  const talk = $('#talk') ? radioButton($('#talk'), {
    make: onChange => new Radio({ channel: api.voiceChannel({ session_id: sid }), uid: me.id, name: me.profile?.display_name || $t('Compagno'), onChange }),
    onPeople: (list, r) => { if ($('#vlist')) $('#vlist').innerHTML = list.map(voiceItem).join('') || (r?.state === 'on' ? `<span class="small muted">${$t('In linea ci sei solo tu.')}</span>` : ''); },
  }) : null;
  if ($('#end')) $('#end').onclick = async () => {
    if (!(await confirmBox($t('Chiudere l\'uscita per tutti? Chi è ancora in giro non si vedrà più sulla mappa, ma potrà salvare il proprio giro.'), $t('Chiudi')))) return;
    await api.endSession(sid); toast($t('Uscita chiusa')); refresh();
  };
  live ? watch() : replay();
  return () => { stopAll(); talk?.stop(); map.remove(); };
}
