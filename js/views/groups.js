// Gruppi, inviti, uscite di gruppo con posizione live e replay.
import * as api from '../api.js';
import { me, sb } from '../api.js';
import { $, $$, esc, go, toast, sheet, confirmBox, promptBox, share, fmtKm, fmtDur, fmtDate, fmtInt, ago, staleText, I } from '../ui.js';
import { nav, topbar, refresh } from '../app.js';
import { rideItem } from './rides.js';
import { decode } from '../track.js';
import { makeMap, dotIcon, RIDER_COLORS } from '../map.js';
import { Radio, radioSupported, radioButton, voiceItem } from '../radio.js';

const base = () => location.origin + location.pathname;

export async function viewGroups(app) {
  const [groups, active] = await Promise.all([api.myGroups(), api.activeSessions().catch(() => [])]);
  const live = new Set(active.map(s => s.group_id));
  app.innerHTML = `<div class="page">${topbar('Gruppi')}
    <div class="row"><button class="btn primary grow" id="new">${I.plus} Crea gruppo</button><button class="btn grow" id="join">Entra con codice</button></div>
    <div class="list" style="margin-top:14px">${groups.length ? groups.map(g => `<a class="item" href="#/gruppo/${g.id}"><div class="grow"><div class="t">${esc(g.name)}</div><div class="s">${g.role === 'owner' ? 'Creato da te' : 'Membro'}</div></div>${live.has(g.id) ? '<span class="pill live">Uscita in corso</span>' : ''}</a>`).join('') : '<p class="empty">Non fai ancora parte di nessun gruppo. Creane uno e invita gli amici, o entra con il codice che ti hanno mandato.</p>'}</div>
  </div>${nav('groups')}`;
  $('#new').onclick = async () => {
    const n = await promptBox('Nome del gruppo', { placeholder: 'Per esempio: Motoclub della domenica', ok: 'Crea' });
    if (!n) return;
    try { const id = await api.createGroup(n.slice(0, 60)); go('#/gruppo/' + id); } catch (e) { toast(api.errText(e)); }
  };
  $('#join').onclick = async () => {
    const c = await promptBox('Codice del gruppo', { placeholder: 'Per esempio: 7F3A9C21', ok: 'Avanti' });
    if (c) go('#/entra/' + encodeURIComponent(c.replace(/\s/g, '').toUpperCase()));
  };
}

export async function viewJoin(app, { params: [code] }) {
  const g = await api.groupPreview(code).catch(() => null);
  if (!g) { app.innerHTML = `<div class="page">${topbar('Entra in un gruppo', '#/gruppi')}<p class="empty">Codice non valido o scaduto.</p></div>${nav('groups')}`; return; }
  const mine = (await api.myGroups()).find(x => x.id === g.id);
  if (mine) return go('#/gruppo/' + g.id);
  app.innerHTML = `<div class="page">${topbar('Invito', '#/gruppi')}
    <div class="hero"><p class="muted" style="margin:0">Ti hanno invitato in</p><div class="big">${esc(g.name)}</div><p class="muted">${g.members} ${g.members === 1 ? 'membro' : 'membri'}</p></div>
    <p>Entrando, i membri vedranno i giri che registri nelle uscite del gruppo e la tua posizione durante le uscite.</p>
    <button class="btn primary go" id="j">Entra nel gruppo</button></div>${nav('groups')}`;
  $('#j').onclick = async () => {
    try { const id = await api.joinGroup(code); toast('Sei nel gruppo'); go('#/gruppo/' + id); } catch (e) { toast(api.errText(e)); }
  };
}

export async function viewGroup(app, { params: [id] }) {
  const g = await api.getGroup(id);
  if (!g) { app.innerHTML = `<div class="page">${topbar('Gruppo', '#/gruppi')}<p class="empty">Gruppo non trovato o non ne fai parte.</p></div>${nav('groups')}`; return; }
  const [members, sessions, rides] = await Promise.all([api.groupMembers(id), api.groupSessions(id), api.groupRides(id)]);
  const owner = g.owner_id === me.id;
  const mine = members.find(m => m.user_id === me.id);
  const active = sessions.filter(s => !s.ended_at && Date.now() - new Date(s.started_at) < 18 * 3600e3);
  const past = sessions.filter(s => !active.includes(s));
  const link = base() + '#/entra/' + g.invite_code;
  app.innerHTML = `<div class="page">${topbar(g.name, '#/gruppi')}
    ${active.map(s => `<a class="item" href="#/uscita/${s.id}" style="border-color:var(--accent)"><div class="grow"><span class="pill live">In corso</span><div class="t" style="margin-top:4px">${esc(s.name)}</div><div class="s">Iniziata ${ago(s.started_at)}</div></div><span class="btn sm primary">Apri</span></a>`).join('')}
    <button class="btn primary go" id="startS" style="margin-top:10px">Avvia un'uscita di gruppo</button>
    <h3>Invita</h3>
    <div class="card stack">
      <div class="row"><div class="grow"><div class="small muted">Codice</div><div class="code">${esc(g.invite_code)}</div></div><button class="btn" id="shareInv">${I.share} Manda il link</button></div>
      <form id="invF" class="row"><input type="text" id="invU" class="grow" style="flex:1" placeholder="Invita per nome utente" autocomplete="off" autocapitalize="none"><button class="btn">Invita</button></form>
      ${owner ? '<button class="btn sm ghost" id="newCode" style="justify-self:start">Cambia codice (quello vecchio smette di funzionare)</button>' : ''}
    </div>
    <h3>Membri (${members.length})</h3>
    <div class="list">${members.map(m => `<div class="item"><div class="grow"><div class="t">${esc(m.profiles?.display_name)}${m.user_id === me.id ? ' (tu)' : ''}</div><div class="s">@${esc(m.profiles?.username)}${m.role === 'owner' ? ' · creatore' : ''}</div></div>${owner && m.user_id !== me.id ? `<button class="btn sm" data-menu="${m.user_id}">Gestisci</button>` : ''}</div>`).join('')}</div>
    <h3>Giri del gruppo</h3>
    <div class="list">${rides.length ? rides.slice(0, 30).map(r => rideItem(r, { showOwner: true })).join('') : '<p class="empty">Nessun giro ancora: avviate un\'uscita.</p>'}</div>
    ${past.length ? `<h3>Uscite passate</h3><div class="list">${past.map(s => `<a class="item" href="#/uscita/${s.id}"><div class="grow"><div class="t">${esc(s.name)}</div><div class="s">${fmtDate(s.started_at)}</div></div><span class="btn sm">Replay</span></a>`).join('')}</div>` : ''}
    <h3>Gruppo</h3>
    ${!owner && mine ? `<label class="check" style="margin-bottom:10px"><input type="checkbox" id="allowReset" ${mine.allow_reset ? 'checked' : ''}><span><b>Chi ha creato il gruppo può reimpostare la mia password</b><span class="small muted">Utile se perdi sia la password sia il codice di recupero. Attivalo solo se ti fidi: con una nuova password potrebbe entrare nel tuo account. Se lo fa, ricevi una notifica.</span></span></label>` : ''}
    <div class="stack">${owner ? '<button class="btn" id="ren">Rinomina il gruppo</button><button class="btn danger" id="delG">Elimina il gruppo</button>' : '<button class="btn danger" id="leave">Esci dal gruppo</button>'}</div>
  </div>${nav('groups')}`;

  $('#startS').onclick = async () => {
    const n = await promptBox('Nome dell\'uscita', { value: `Uscita del ${new Date().toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}`, ok: 'Avvia' });
    if (!n) return;
    try { const sid = await api.startSession(id, n.slice(0, 80)); toast('Uscita avviata: ho avvisato il gruppo'); go('#/registra/' + sid); }
    catch (e) { toast(api.errText(e)); }
  };
  $('#shareInv').onclick = () => share({ title: `Gruppo ${g.name} su Piega`, text: `Entra nel gruppo «${g.name}» su Piega (codice ${g.invite_code})`, url: link });
  $('#invF').onsubmit = async e => {
    e.preventDefault();
    const u = $('#invU').value.trim(); if (!u) return;
    try { const p = await api.inviteUser(id, u); toast(`Invito mandato a ${p.display_name}`); $('#invU').value = ''; } catch (er) { toast(api.errText(er)); }
  };
  if (owner) {
    $('#newCode').onclick = async () => { if (await confirmBox('Cambiare il codice? I link già mandati smetteranno di funzionare.', 'Cambia')) { await api.newInviteCode(id); refresh(); } };
    $('#ren').onclick = async () => { const n = await promptBox('Nome del gruppo', { value: g.name }); if (n) { await api.renameGroup(id, n.slice(0, 60)); refresh(); } };
    $('#delG').onclick = async () => {
      if (!(await confirmBox('Eliminare il gruppo? I giri restano ai loro autori, ma non saranno più condivisi col gruppo.', 'Elimina', true))) return;
      try { await api.deleteGroup(id); go('#/gruppi'); } catch (e) { toast(api.errText(e)); }
    };
    $$('[data-menu]').forEach(b => b.onclick = () => {
      const m = members.find(x => x.user_id === b.dataset.menu);
      sheet(`<h2>${esc(m.profiles?.display_name)}</h2><div class="stack" style="margin-top:12px">${m.allow_reset ? '<button class="btn" id="pw">Imposta una nuova password</button>' : '<p class="small muted" style="margin:0">Se dimentica password e codice di recupero, puoi impostargliene una nuova solo se te lo permette dalla pagina del gruppo.</p>'}<button class="btn danger" id="rm">Togli dal gruppo</button><button class="btn" data-close>Chiudi</button></div>`,
        (el, close) => {
          const pw = el.querySelector('#pw');
          if (pw) pw.onclick = async () => {
            close();
            const p = await promptBox(`Nuova password per ${m.profiles?.display_name} (almeno 6 caratteri). Comunicagliela tu.`, { type: 'text', ok: 'Imposta' });
            if (!p) return;
            if (p.length < 6) return toast('Almeno 6 caratteri.');
            try { await api.resetMemberPassword(m.user_id, p); toast('Password cambiata'); } catch (e) { toast(api.errText(e)); }
          };
          el.querySelector('#rm').onclick = async () => {
            close();
            if (await confirmBox(`Togliere ${m.profiles?.display_name} dal gruppo?`, 'Togli', true)) { await api.removeMember(id, m.user_id); refresh(); }
          };
        });
    });
  } else {
    const ar = $('#allowReset');
    if (ar) ar.onchange = async () => {
      try { await api.setAllowReset(id, ar.checked); toast(ar.checked ? 'Permesso dato' : 'Permesso tolto'); }
      catch (e) { ar.checked = !ar.checked; toast(api.errText(e)); }
    };
    $('#leave').onclick = async () => { if (await confirmBox('Uscire dal gruppo?', 'Esci', true)) { await api.removeMember(id, me.id); go('#/gruppi'); } };
  }
}

// --------------------------------------------------------------- uscita: live + replay
export async function viewSession(app, { params: [sid] }) {
  const s = await api.getSession(sid);
  if (!s) { app.innerHTML = `<div class="page">${topbar('Uscita', '#/gruppi')}<p class="empty">Uscita non trovata.</p></div>${nav('groups')}`; return; }
  const isActive = !s.ended_at && Date.now() - new Date(s.started_at) < 18 * 3600e3;
  const rides = await api.sessionRides(sid);
  const members = await api.groupMembers(s.group_id);
  const colorOf = {}; members.forEach((m, i) => { colorOf[m.user_id] = RIDER_COLORS[i % RIDER_COLORS.length]; });
  const nameOf = uid => members.find(m => m.user_id === uid)?.profiles?.display_name || '?';

  app.innerHTML = `<div class="page">${topbar(s.name, '#/gruppo/' + s.group_id)}
    <p class="muted small" style="margin-top:-4px">${esc(s.groups?.name || '')} · ${fmtDate(s.started_at)} ${isActive ? '<span class="pill live">In corso</span>' : ''}</p>
    <div id="alerts"></div>
    <div class="seg" id="mode" style="margin:8px 0"><button data-m="live" class="${isActive ? 'on' : ''}" ${isActive ? '' : 'disabled'}>Dove sono</button><button data-m="replay" class="${isActive ? '' : 'on'}">Replay</button></div>
    <div class="map" id="map"></div>
    <div id="ctl" style="margin-top:8px"></div>
    ${isActive && radioSupported() ? '<div id="vbox" class="vbox" hidden><button class="btn" id="talk"></button><div class="glist in" id="vlist"></div></div>' : '<div id="vbox" hidden></div>'}
    <div id="who" class="list" style="margin-top:8px"></div>
    ${isActive ? `<div class="row" style="margin-top:12px"><a class="btn primary grow" href="#/registra/${sid}">Registra in questa uscita</a></div>` : ''}
    <h3>Giri dell'uscita</h3>
    <div class="list">${rides.length ? rides.map(r => rideItem(r, { showOwner: true })).join('') : '<p class="empty">Nessun giro salvato ancora.</p>'}</div>
    ${isActive ? '<button class="btn block" id="end" style="margin-top:16px">Chiudi l\'uscita</button>' : ''}
  </div>${nav('groups')}`;

  const map = makeMap($('#map'));
  map.setView([42.5, 12.5], 6);
  const layer = L.layerGroup().addTo(map);
  let mode = isActive ? 'live' : 'replay';
  let channel = null, poll = null, timer = null;

  // allarmi aperti di questa uscita
  const showAlerts = async () => {
    const data = await api.sessionAlerts(sid).catch(() => []);
    $('#alerts').innerHTML = data.map(a => `<a class="banner alert" href="#/allarme/${a.id}" style="display:block;margin-bottom:8px;text-decoration:none"><b>⚠️ Possibile caduta: ${esc(nameOf(a.user_id))}</b> · ${ago(a.created_at)} · tocca per i dettagli</a>`).join('');
  };
  showAlerts();

  async function live() {
    stopAll(); layer.clearLayers();
    $('#ctl').innerHTML = '<p class="small muted">Posizioni aggiornate ogni 10 secondi da chi sta registrando in questa uscita.</p>';
    $('#vbox').hidden = false;
    const markers = {};
    const draw = rows => {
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
      $('#who').innerHTML = list.length ? list.map(([uid, m]) => { const st = staleText(m._upd); return `<button class="item${st ? ' stale' : ''}" data-fly="${uid}" style="width:100%;text-align:left"><span class="marker-dot" style="background:${colorOf[uid]};flex:none"></span><div class="grow"><div class="t">${esc(nameOf(uid))}</div><div class="s">${st ? `<span style="color:var(--warn)">${st}</span>` : `${fmtInt(m._spd || 0)} km/h · ${ago(m._upd)}`}</div></div></button>`; }).join('')
        : '<p class="empty">Nessuno sta registrando in questo momento.</p>';
      $$('[data-fly]').forEach(b => b.onclick = () => map.flyTo(markers[b.dataset.fly].getLatLng(), 15));
      if (list.length && !draw.fitted) { map.fitBounds(L.latLngBounds(list.map(([, m]) => m.getLatLng())).pad(0.3), { maxZoom: 15 }); draw.fitted = true; }
    };
    draw(await api.sessionPositions(sid));
    channel = sb.channel('sess-' + sid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'live_positions', filter: `session_id=eq.${sid}` }, p => draw([p.new]))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts', filter: `session_id=eq.${sid}` }, () => showAlerts())
      .subscribe();
    // rete di sicurezza: rilegge ogni 20 s (chi esce dall'uscita non manda eventi con session_id)
    poll = setInterval(async () => {
      showAlerts().catch(() => {});
      const rows = await api.sessionPositions(sid).catch(() => null);
      if (!rows) return;
      const here = new Set(rows.map(r => r.user_id));
      draw(rows.concat(Object.keys(markers).filter(uid => !here.has(uid)).map(uid => ({ user_id: uid, active: false }))));
    }, 15000);
  }

  async function replay() {
    stopAll(); layer.clearLayers(); $('#who').innerHTML = ''; $('#vbox').hidden = true;
    if (!rides.length) { $('#ctl').innerHTML = '<p class="empty">Il replay sarà disponibile quando qualcuno avrà salvato il proprio giro.</p>'; return; }
    $('#ctl').innerHTML = '<p class="small muted">Carico le tracce…</p>';
    const tracks = (await Promise.all(rides.map(r => api.getRide(r.id)))).filter(Boolean).map(t => {
      const ss = decode(t.track), t0 = new Date(t.ride.started_at).getTime();
      return { ride: t.ride, s: ss.map(p => ({ ...p, T: t0 + p.t })), color: colorOf[t.ride.owner_id] || '#fff' };
    }).filter(t => t.s.length > 1);
    if (!tracks.length) { $('#ctl').innerHTML = '<p class="empty">Nessuna traccia disponibile.</p>'; return; }
    const T0 = Math.min(...tracks.map(t => t.s[0].T)), T1 = Math.max(...tracks.map(t => t.s[t.s.length - 1].T));
    const all = [];
    for (const t of tracks) {
      const ll = t.s.filter((_, i) => i % 5 === 0).map(p => [p.la, p.lo]);
      L.polyline(ll, { color: t.color, weight: 3, opacity: 0.45 }).addTo(layer);
      t.mk = L.marker([t.s[0].la, t.s[0].lo], { icon: dotIcon(t.color, esc(nameOf(t.ride.owner_id))) }).addTo(layer);
      t.idx = 0; all.push(...ll);
    }
    map.fitBounds(L.latLngBounds(all), { padding: [20, 20] });
    let now = T0, playing = false, speed = 16, lastF = 0;
    $('#ctl').innerHTML = `<div class="row"><button class="btn icon" id="pp" aria-label="Avvia">${I.play}</button><input type="range" id="sl" min="0" max="1000" value="0" style="flex:1;accent-color:var(--accent)"><select id="sp" style="width:auto"><option value="4">×4</option><option value="16" selected>×16</option><option value="64">×64</option></select></div><div class="row small muted" style="justify-content:space-between"><span id="tm"></span><span>${fmtDur((T1 - T0) / 1000)}</span></div>`;
    const place = () => {
      for (const t of tracks) {
        let i = t.idx;
        if (t.s[i].T > now) i = 0;
        while (i < t.s.length - 1 && t.s[i + 1].T <= now) i++;
        t.idx = i;
        const a = t.s[i], b = t.s[Math.min(i + 1, t.s.length - 1)];
        const k = b.T > a.T ? Math.max(0, Math.min(1, (now - a.T) / (b.T - a.T))) : 0;
        t.mk.setLatLng([a.la + (b.la - a.la) * k, a.lo + (b.lo - a.lo) * k]);
        t.cur = a;
      }
      $('#tm').textContent = fmtDur((now - T0) / 1000) + ' · ' + new Date(now).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      $('#sl').value = Math.round(((now - T0) / ((T1 - T0) || 1)) * 1000);
      $('#who').innerHTML = tracks.map(t => `<div class="item"><span class="marker-dot" style="background:${t.color};flex:none"></span><div class="grow"><div class="t">${esc(nameOf(t.ride.owner_id))}</div></div><div class="k"><b>${fmtInt(t.cur?.s || 0)}</b><span>km/h · ${fmtInt(Math.abs(t.cur?.l || 0))}°</span></div></div>`).join('');
    };
    const frame = ts => {
      if (!playing) return;
      if (lastF) now = Math.min(T1, now + (ts - lastF) * speed);
      lastF = ts; place();
      if (now >= T1) { playing = false; $('#pp').innerHTML = I.play; return; }
      timer = requestAnimationFrame(frame);
    };
    $('#pp').onclick = () => {
      playing = !playing; $('#pp').innerHTML = playing ? I.pause : I.play;
      if (playing) { if (now >= T1) now = T0; lastF = 0; timer = requestAnimationFrame(frame); }
    };
    $('#sl').oninput = e => { now = T0 + (e.target.value / 1000) * (T1 - T0); tracks.forEach(t => { t.idx = 0; }); place(); };
    $('#sp').onchange = e => { speed = +e.target.value; };
    place();
  }

  function stopAll() {
    if (channel) { sb.removeChannel(channel); channel = null; }
    clearInterval(poll); cancelAnimationFrame(timer);
  }
  $$('#mode button').forEach(b => b.onclick = () => {
    if (b.disabled) return;
    mode = b.dataset.m; $$('#mode button').forEach(x => x.classList.toggle('on', x === b));
    mode === 'live' ? live() : replay();
  });
  // voce con chi è in giro, anche da casa: solo per chi è nel gruppo
  const talk = $('#talk') ? radioButton($('#talk'), {
    make: onChange => new Radio({ channel: api.voiceChannel({ session_id: sid }), uid: me.id, name: me.profile?.display_name || 'Compagno', onChange }),
    onPeople: (list, r) => { if ($('#vlist')) $('#vlist').innerHTML = list.map(voiceItem).join('') || (r?.state === 'on' ? '<span class="small muted">In linea ci sei solo tu.</span>' : '<span class="small muted">Parla con chi è in giro.</span>'); },
  }) : null;
  const endBtn = $('#end');
  if (endBtn) endBtn.onclick = async () => {
    if (!(await confirmBox('Chiudere l\'uscita per tutti? Chi sta registrando potrà comunque salvare il proprio giro.', 'Chiudi'))) return;
    await api.endSession(sid); toast('Uscita chiusa'); refresh();
  };
  mode === 'live' ? live() : replay();
  return () => { stopAll(); talk?.stop(); map.remove(); };
}
