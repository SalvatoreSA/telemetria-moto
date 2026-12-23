// Home, accesso, avvisi, impostazioni, allarme, segui un amico.
import * as api from '../api.js';
import { me, sb } from '../api.js';
import { $, $$, esc, go, toast, sheet, confirmBox, promptBox, share, shareFile, fmtKm, fmtDate, fmtInt, fmtDur, ago, staleText, I, LOGO, countUp, leanStrip, leanTrend } from '../ui.js';
import { listDiag, deleteDiag, diagBlob, diagName, blobToBase64Parts } from '../diag.js';
import { idb } from '../idb.js';
import { nav, topbar, afterLogin, setUnread, refresh } from '../app.js';
import { rideItem } from './rides.js';
import { dueServices } from '../garage.js';
import { crashAlarm } from './record.js';
import { Radio, radioSupported, radioButton, voiceItem } from '../radio.js';
import { coachCard, realRide } from '../coach.js';
import { cockpitHTML, cockpitUI, roadMap } from '../cockpit.js';
import { loadCalibration, saveCalibration, signsUsable, resetGyroOrder } from '../recorder.js';
import { makeMap, dotIcon, BASEMAP } from '../map.js';

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export async function viewHome(app) {
  const [rides, active, invites, pending, hasCode, garage] = await Promise.all([
    api.myRides().catch(() => []), api.activeSessions().catch(() => []), api.myInvites().catch(() => []), api.myPending(),
    api.hasRecoveryCode().catch(() => true), api.garage().catch(() => null),
  ]);
  const due = dueServices(garage || []);
  const total = rides.reduce((s, r) => s + r.distance_m, 0);
  const real = rides.filter(realRide);
  const maxL = Math.max(0, ...rides.map(r => r.max_lean_left || 0)), maxR = Math.max(0, ...rides.map(r => r.max_lean_right || 0));
  // un grado alla volta: il massimo di ogni giro vero (ultimi 10) e il confronto dell'ultimo col meglio di prima
  const lean = r => Math.max(r.max_lean_left || 0, r.max_lean_right || 0);
  const trend = real.slice(0, 10).map(lean).reverse();
  const lastL = trend.length ? trend[trend.length - 1] : 0, before = real.slice(1).map(lean), prevBest = before.length ? Math.max(...before) : 0;
  const trendTxt = !before.length ? '' : lastL > prevBest
    ? `<b class="rec">Nuovo massimo: +${fmtInt(lastL - prevBest)}° sul precedente</b>`
    : `Ultimo giro <b>${fmtInt(lastL)}°</b> · il tuo massimo ${fmtInt(prevBest)}°`;
  app.innerHTML = `<div class="page">
    <div class="top"><div class="brand">${LOGO}<b>Piega</b></div>${rides.length ? `<span class="small muted">${rides.length} ${rides.length === 1 ? 'giro' : 'giri'} · ${fmtKm(total)} km</span>` : ''}<a class="btn icon ghost" href="#/impostazioni" aria-label="Impostazioni">${I.gear}</a></div>
    ${!standalone() ? `<p class="banner info">${isIOS ? 'Per le notifiche e per usarla a tutto schermo, aggiungi Piega alla Home: tocca Condividi in Safari, poi «Aggiungi alla schermata Home».' : 'Installa Piega sul telefono: dal menu del browser scegli «Installa app» o «Aggiungi a schermata Home».'}</p>` : ''}
    ${hasCode ? '' : '<a class="banner" href="#/impostazioni" style="display:block;margin-top:8px;text-decoration:none">Crea il tuo <b>codice di recupero</b>: senza, se dimentichi la password non puoi più entrare. Tocca qui.</a>'}
    ${invites.map(i => `<div class="banner" style="margin-top:8px">${esc(i.profiles?.display_name || 'Qualcuno')} ti ha invitato nel gruppo <b>${esc(i.groups?.name)}</b>. <span class="row" style="margin-top:8px"><button class="btn sm primary" data-acc="${i.id}">Entra</button><button class="btn sm" data-dec="${i.id}">No, grazie</button></span></div>`).join('')}
    ${active.map(s => `<a class="item" href="#/uscita/${s.id}" style="margin-top:8px;border-color:var(--accent)"><div class="grow"><span class="pill live">Uscita in corso</span><div class="t" style="margin-top:4px">${esc(s.name)}</div><div class="s">${esc(s.groups?.name)} · iniziata ${ago(s.started_at)}</div></div><span class="btn sm primary" data-rec="${s.id}">Unisciti</span></a>`).join('')}
    <div class="hero paper">
      ${rides.length ? `<div class="lbl">La tua piega massima</div>
      <div class="two" role="img" aria-label="Piega massima: ${fmtInt(maxL)}° a sinistra, ${fmtInt(maxR)}° a destra"><b class="l">${fmtInt(maxL)}°</b><b class="r">${fmtInt(maxR)}°</b></div>
      <div class="sides" aria-hidden="true"><span>sinistra</span><span>destra</span></div>
      ${leanStrip(maxL, maxR)}` : `<div class="lbl">Ciao ${esc(me.profile?.display_name || '')}</div><div class="big">Pronto?</div>
      <p class="muted" style="margin:6px 0 0">Fissa il telefono al manubrio e registra il primo giro.</p>`}
    </div>
    ${trend.length >= 2 ? `<div class="trend"><div class="tl"><span>Ultimi ${trend.length} giri · massimo per giro</span></div>${leanTrend(trend)}<div class="tl"><span></span><span>${trendTxt}</span></div></div>` : ''}
    <a class="btn primary go" href="#/registra" style="margin-top:14px">Inizia un giro <i aria-hidden="true">›</i></a>
    ${real.length >= 3 ? '<div id="aiHome" style="margin-top:12px"></div>' : rides.length ? `<p class="small muted" style="margin:12px 2px 0">Il tuo coach AI arriva dopo 3 giri veri (oltre 1 km): ${real.length ? `ne hai ${real.length}` : 'per ora nessuno'}.</p>` : ''}
    ${pending.length ? `<p class="banner" style="margin-top:12px">${pending.length} ${pending.length === 1 ? 'giro da caricare' : 'giri da caricare'}: partono da soli appena c'è rete.</p>` : ''}
    ${garage ? `<h3>Garage</h3><a class="item" href="#/garage"><div class="grow">${garage.length ? `<div class="t">${garage.map(b => esc(b.name)).join(', ')}</div><div class="s">${due.length ? due.slice(0, 2).map(x => `<span class="${x.st.level === 'late' ? 'late' : ''}">${esc(x.s.name)}: ${x.st.txt.join(', ')}</span>`).join(' · ') : garage.map(b => fmtInt(b.km) + ' km').join(' · ') + (garage.some(b => b.services.length) ? ' · nessuna scadenza vicina' : '')}</div>` : '<div class="t">Aggiungi la tua moto</div><div class="s">Chilometri che crescono da soli e scadenze di tagliando, gomme e catena</div>'}</div></a>` : ''}
    <h3>Ultimi giri</h3>
    <div class="list">${rides.length ? rides.slice(0, 5).map(r => rideItem(r)).join('') : '<p class="empty">Ancora nessun giro.</p>'}</div>
    ${rides.length > 5 ? '<a class="btn block ghost" href="#/giri" style="margin-top:8px">Tutti i giri</a>' : ''}
  </div>${nav('home')}`;
  countUp(app);
  if (real.length >= 3) coachCard($('#aiHome'), {
    kind: 'history', title: 'Il tuo coach',
    intro: `Un istruttore di guida sportiva virtuale legge l'andamento dei tuoi ${real.length} giri: come stai crescendo, cosa ti limita e cosa allenare nelle prossime uscite.`,
    stale: a => a.rides_count !== real.length || +new Date(a.last_ride_at) !== +new Date(real[0].started_at),
    body: () => ({ tipo: 'history' }),
  });
  $$('[data-rec]').forEach(b => b.onclick = e => { e.preventDefault(); go('#/registra/' + b.dataset.rec); });
  $$('[data-acc]').forEach(b => b.onclick = async () => { try { const g = await api.answerInvite(b.dataset.acc, true); toast('Sei nel gruppo'); go('#/gruppo/' + g); } catch (e) { toast(api.errText(e)); } });
  $$('[data-dec]').forEach(b => b.onclick = async () => { await api.answerInvite(b.dataset.dec, false).catch(() => {}); refresh(); });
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
        ${mode === 'signup' ? '<p class="small muted" style="margin:0">Niente email: appena creato l\'account ricevi un codice di recupero da conservare, che ti serve se dimentichi la password.</p>' : ''}
        <p class="err small" id="ae" role="alert"></p>
        <button class="btn primary go">${mode === 'login' ? 'Accedi' : 'Crea account'}</button>
      </form>
      ${mode === 'login' ? '<button type="button" class="btn ghost block" id="forgot" style="margin-top:10px">Password dimenticata?</button>' : ''}</div>`;
    $$('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); });
    const fg = $('#forgot'); if (fg) fg.onclick = () => forgotPassword($('#u').value.trim());
    $('#af').onsubmit = async e => {
      e.preventDefault();
      const u = $('#u').value.trim(), p = $('#p').value, btn = e.target.querySelector('button.primary');
      btn.disabled = true; $('#ae').textContent = '';
      try {
        if (mode === 'login') await api.signIn(u, p);
        else {
          await api.signUp(u, p, $('#dn').value.trim());
          // senza email il codice è l'unico modo per rientrare da soli: si mostra subito
          const code = await api.createRecoveryCode().catch(() => null);
          if (code) await showRecoveryCode(code, 'Account creato.');
        }
        afterLogin();
      } catch (er) { $('#ae').textContent = api.errText(er); btn.disabled = false; }
    };
  };
  draw();
}

// Il codice si vede solo qui, una volta: niente chiusura toccando fuori dal pannello.
export function showRecoveryCode(code, intro = '') {
  return new Promise(res => sheet(`<h2>Codice di recupero</h2>
    <p>${esc(intro)} Se dimentichi la password, con questo codice ne imposti una nuova. <b>Conservalo adesso</b> (screenshot o note): non lo vedrai più.</p>
    <div class="code" style="font-size:24px;letter-spacing:.08em;text-align:center;margin:16px 0;user-select:all;-webkit-user-select:all">${esc(code)}</div>
    <div class="stack"><button class="btn" id="copy">Copia il codice</button><button class="btn primary" id="done">L'ho conservato</button></div>`,
    (el, close) => {
      el.querySelector('#copy').onclick = async () => {
        try { await navigator.clipboard.writeText(code); toast('Codice copiato'); } catch { toast('Copia non riuscita: scrivilo a mano.'); }
      };
      el.querySelector('#done').onclick = () => { close(); res(); };
    }, { modal: true }));
}

function forgotPassword(username = '') {
  sheet(`<form id="rf" class="stack"><h2>Nuova password</h2>
    <p class="small muted" style="margin:0">Ti serve il codice di recupero avuto quando hai creato l'account (o l'ultimo generato nelle impostazioni).</p>
    <label class="f">Nome utente<input type="text" id="ru" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required value="${esc(username)}"></label>
    <label class="f">Codice di recupero<input type="text" id="rc" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" required></label>
    <label class="f">Nuova password<input type="password" id="rp" autocomplete="new-password" minlength="6" required></label>
    <p class="err small" id="re" role="alert"></p>
    <div class="row"><button type="button" class="btn grow" data-close>Annulla</button><button class="btn primary grow">Imposta</button></div>
    <p class="small muted" style="margin:0">Non hai il codice? Se nella pagina di un tuo gruppo hai permesso a chi l'ha creato di reimpostare la tua password, chiedilo a quella persona.</p></form>`,
    (el, close) => {
      el.querySelector('#rf').onsubmit = async e => {
        e.preventDefault();
        const u = el.querySelector('#ru').value.trim(), c = el.querySelector('#rc').value, p = el.querySelector('#rp').value;
        const btn = el.querySelector('button.primary'), err = el.querySelector('#re');
        btn.disabled = true; err.textContent = '';
        try {
          await api.recoverAccount(u, c, p);
          await api.signIn(u, p);
          close();
          // il codice usato non vale più: se ne crea subito uno nuovo
          const code = await api.createRecoveryCode().catch(() => null);
          if (code) await showRecoveryCode(code, 'Password cambiata. Il codice che hai usato non vale più: ecco quello nuovo.');
          else toast('Password cambiata. Crea un nuovo codice di recupero nelle impostazioni.', 5000);
          afterLogin();
        } catch (er) { err.textContent = api.errText(er); btn.disabled = false; }
      };
    }, { modal: true });
}

export async function viewNotifications(app) {
  const [list, invites] = await Promise.all([api.notifications(), api.myInvites().catch(() => [])]);
  app.innerHTML = `<div class="page">${topbar('Avvisi')}
    ${invites.length ? `<h3>Inviti</h3><div class="list">${invites.map(i => `<div class="item"><div class="grow"><div class="t">${esc(i.groups?.name)}</div><div class="s">da ${esc(i.profiles?.display_name || '?')} · ${ago(i.created_at)}</div></div><button class="btn sm primary" data-acc="${i.id}">Entra</button><button class="btn sm" data-dec="${i.id}">No</button></div>`).join('')}</div>` : ''}
    <h3>Notifiche</h3>
    <div class="list">${list.length ? list.map(n => `<a class="item" href="${esc(n.url || '#/notifiche')}" style="${n.read ? '' : 'border-color:var(--accent)'}"><div class="grow"><div class="t">${esc(n.title)}</div><div class="s" style="white-space:normal">${esc(n.body)}</div><div class="s">${ago(n.created_at)}</div></div></a>`).join('') : '<p class="empty">Nessuna notifica.</p>'}</div>
  </div>${nav('bell')}`;
  $$('[data-acc]').forEach(b => b.onclick = async () => { try { const g = await api.answerInvite(b.dataset.acc, true); toast('Sei nel gruppo'); go('#/gruppo/' + g); } catch (e) { toast(api.errText(e)); } });
  $$('[data-dec]').forEach(b => b.onclick = async () => { await api.answerInvite(b.dataset.dec, false).catch(() => {}); refresh(); });
  api.markRead().then(() => setUnread(0));
}

// registrazione in corso (per non inviare a metà quella del giro che si sta registrando)
async function idbRecording() { try { return await idb.getMeta('rec'); } catch { return null; } }

export async function viewSettings(app) {
  const cal = loadCalibration();
  const diags = await listDiag();
  const rec = await idbRecording();
  const [ps, hasCode, admin] = await Promise.all([api.pushState().catch(() => 'unsupported'), api.hasRecoveryCode().catch(() => true), api.isAdmin().catch(() => false)]);
  app.innerHTML = `<div class="page">${topbar('Impostazioni', '#/')}
    <h3>Profilo</h3>
    <div class="card stack"><div><div class="small muted">Nome utente</div><b>@${esc(me.profile?.username)}</b></div>
      <label class="f">Nome visibile<input type="text" id="dn" maxlength="40" value="${esc(me.profile?.display_name)}"></label>
      <button class="btn" id="saveDn">Salva nome</button>
      <button class="btn" id="pw">Cambia password</button></div>
    <h3>Codice di recupero</h3>
    <div class="card stack">
      <p style="margin:0" class="small">${hasCode ? 'Hai un codice di recupero: con quello imposti una nuova password se la dimentichi. Se l\'hai perso, generane uno nuovo: il vecchio smette di funzionare.' : '<b>Non hai un codice di recupero.</b> Senza, se dimentichi la password non puoi più entrare.'}</p>
      <button class="btn ${hasCode ? '' : 'primary'}" id="rcode">${hasCode ? 'Genera un nuovo codice' : 'Crea il codice di recupero'}</button>
    </div>
    <h3>Notifiche</h3>
    <div class="card stack">
      <p style="margin:0">Inviti, uscite di gruppo, giri condivisi e soprattutto <b>allarmi di caduta</b> dei compagni.</p>
      ${ps === 'unsupported' ? `<p class="banner">${isIOS && !standalone() ? 'Su iPhone le notifiche funzionano solo dopo aver aggiunto Piega alla schermata Home (Condividi → Aggiungi alla schermata Home) e averla aperta da lì.' : 'Questo browser non supporta le notifiche push.'}</p>`
        : ps === 'denied' ? '<p class="banner">Hai bloccato le notifiche: riattivale dalle impostazioni del browser per questo sito.</p>'
        : `<button class="btn ${ps === 'on' ? '' : 'primary'}" id="push">${ps === 'on' ? 'Notifiche attive: disattiva' : 'Attiva le notifiche'}</button>`}
    </div>
    <h3>Sensori</h3>
    <div class="card stack">
      <p style="margin:0" class="small">${cal ? `Calibrato il ${new Date(cal.at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}. ${signsUsable(cal) ? 'L\'orientamento dei sensori è già stato appreso.' : 'L\'orientamento dei sensori si impara da solo nei primi minuti di guida.'}` : 'Non ancora calibrato: Piega si calibra da sola in marcia, o lo fai tu prima di partire.'}</p>
      ${cal ? '<button class="btn" id="resetSigns">Azzera l\'orientamento appreso</button><p class="small muted" style="margin:0">Fallo se cambi telefono o supporto e destra/sinistra risultano invertite.</p>' : ''}
      <button class="btn" id="testAlarm">Prova l'allarme caduta</button>
    </div>
    <h3 id="diagH">Dati diagnostici</h3>
    <div class="card stack">
      <p style="margin:0" class="small">Con <b>Registrazione diagnostica</b> attiva (si sceglie prima di partire) il telefono salva i dati grezzi di sensori e GPS. Inviali per l'analisi: il giro viene ripassato nel simulatore per migliorare piega e rilevamento caduta. Meglio col Wi-Fi: circa 6 MB per ora di giro.</p>
      ${diags.length ? `<div class="list">${diags.map(d => `<div class="item" data-diag="${esc(d.id)}"><div class="grow"><div class="t">${esc(d.title || 'Giro non salvato')}</div><div class="s">${new Date(d.startedAt).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })} · ${fmtDur((d.durationMs || 0) / 1000)} · ${((d.bytes || 0) / 1048576 * 0.4).toLocaleString('it-IT', { maximumFractionDigits: 1 })} MB circa${d.resumed ? ' · ripresa' : ''}${d.uploadedAt ? ' · <b style="color:var(--ok)">inviata</b>' : ''}</div></div>
        ${rec && rec.active && d.rideT0 === rec.t0 && !d.ended ? '<span class="pill live">In corso</span>' : `<div class="row" style="flex-wrap:nowrap;gap:6px"><button class="btn sm ${d.uploadedAt ? '' : 'primary'}" data-dup>${d.uploadedAt ? 'Reinvia' : 'Invia'}</button><button class="btn sm icon" data-dfile aria-label="Salva il file">${I.share}</button><button class="btn sm icon danger" data-ddel aria-label="Elimina">${I.trash}</button></div>`}</div>`).join('')}</div>`
        : '<p class="small muted" style="margin:0">Nessuna registrazione diagnostica sul telefono.</p>'}
    </div>
    ${admin ? '<h3>Amministrazione</h3><a class="item" href="#/admin"><div class="grow"><div class="t">Backoffice</div><div class="s">Utenti, giri, diagnostica, allarmi e spazio</div></div></a>' : ''}
    <h3>Account</h3>
    <div class="stack"><button class="btn danger" id="out">Esci</button></div>
    <p class="small muted" style="margin-top:24px">Piega · mappe © ${BASEMAP.credit.replace(', ', ', © ')}.</p>
  </div>${nav('settings')}`;
  $('#saveDn').onclick = async () => { const v = $('#dn').value.trim(); if (!v) return; await api.updateProfile(v.slice(0, 40)); toast('Nome salvato'); };
  $('#pw').onclick = async () => {
    const p = await promptBox('Nuova password (almeno 6 caratteri)', { type: 'password' });
    if (!p) return; if (p.length < 6) return toast('Almeno 6 caratteri.');
    try { await api.changePassword(p); toast('Password cambiata'); } catch (e) { toast(api.errText(e)); }
  };
  $('#rcode').onclick = async () => {
    if (hasCode && !(await confirmBox('Generare un nuovo codice? Quello vecchio smetterà di funzionare.', 'Genera'))) return;
    try { await showRecoveryCode(await api.createRecoveryCode()); refresh(); } catch (e) { toast(api.errText(e)); }
  };
  const pb = $('#push');
  if (pb) pb.onclick = async () => {
    pb.disabled = true;
    try { if (ps === 'on') { await api.unsubscribePush(); toast('Notifiche disattivate'); } else { await api.subscribePush(); toast('Notifiche attive'); } }
    catch (e) { toast(api.errText(e)); }
    refresh();
  };
  const rs = $('#resetSigns');
  if (rs) rs.onclick = () => { const c = loadCalibration(); c.signs = null; c.steer = null; saveCalibration(c); resetGyroOrder(); toast('Orientamento azzerato'); refresh(); };
  $('#testAlarm').onclick = () => crashAlarm({ test: true });
  $$('[data-diag]').forEach(row => {
    const id = row.dataset.diag, d = diags.find(x => x.id === id);
    const up = row.querySelector('[data-dup]'), fl = row.querySelector('[data-dfile]'), del = row.querySelector('[data-ddel]');
    if (up) up.onclick = async () => {
      up.disabled = true; up.textContent = 'Preparo…';
      try {
        const { blob, gz } = await diagBlob(id);
        const parts = await blobToBase64Parts(blob);
        await api.uploadDiag(d, parts, { gz, bytes: blob.size }, f => { up.textContent = Math.round(f * 100) + '%'; });
        await idb.putDiagMeta({ ...d, uploadedAt: Date.now() });
        toast('Dati inviati. Grazie.'); refresh();
      } catch (e) { toast(api.errText(e)); up.disabled = false; up.textContent = 'Riprova'; }
    };
    if (fl) fl.onclick = async () => {
      fl.disabled = true;
      try { const { blob, gz, meta } = await diagBlob(id); await shareFile(blob, diagName(meta, gz)); }
      catch (e) { toast(api.errText(e)); }
      fl.disabled = false;
    };
    if (del) del.onclick = async () => {
      if (!(await confirmBox('Eliminare questa registrazione diagnostica dal telefono?', 'Elimina', true))) return;
      await deleteDiag(id); refresh();
    };
  });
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
  if (r) r.onclick = async () => { await api.resolveAlert(id, own); toast('Allarme chiuso'); refresh(); };
  return () => map && map.remove();
}

export async function viewFollow(app, { params: [token] }) {
  // lo stesso cruscotto del pilota, a tutto schermo: i dati arrivano in diretta (10 istanti al secondo,
  // a pacchetti ogni secondo) e si rivedono con un secondo e mezzo di ritardo, così scorrono fluidi.
  // La posizione salvata ogni 10-15 s resta come riserva (e dice nome e stato del giro)
  app.innerHTML = '';
  const dash = document.createElement('div');
  dash.className = 'dash follow';
  dash.innerHTML = cockpitHTML({
    mode: 'Diretta',
    bar: `<span><i class="dot" id="lnk"></i><span id="who">Collegamento…</span></span><span class="num" id="clock">–</span><span>${me.id ? '<a class="pill" href="#/">Chiudi</a>' : `<span class="pill">Piega</span>`}</span>`,
    acts: '<p class="small fstate" id="st">Aspetto i dati del giro…</p><button class="btn" id="talk" hidden></button><a class="btn" id="nav" target="_blank" rel="noopener" hidden>Portami lì</a>',
  });
  // sul body, come il cruscotto del pilota (sopra la fascia della barra di stato)
  document.body.appendChild(dash);
  const ui = cockpitUI(dash), road = roadMap(dash.querySelector('#road'));
  const ro = new ResizeObserver(() => dash.classList.toggle('land', dash.clientWidth > dash.clientHeight));
  ro.observe(dash);
  // la voce c'è solo se il pilota l'ha accesa: chi guarda entra con un tocco
  const talk = radioSupported() ? radioButton(dash.querySelector('#talk'), {
    make: onChange => new Radio({ channel: api.voiceChannel({ token }), uid: me.id, name: me.profile?.display_name || 'Chi ti segue', onChange }),
    onPeople: list => { dash.querySelector('#glist').innerHTML = list.map(voiceItem).join(''); },
  }) : null;
  const DELAY = 1500;
  let q = [], lastMsg = 0, clock = null, info = null, raf = 0, poll = null, alive = true;
  const where = (la, lo) => { const n = $('#nav'); n.hidden = false; n.href = `https://www.google.com/maps/dir/?api=1&destination=${la},${lo}`; };
  const unwatch = api.cockpitWatch(token, p => {
    const now = performance.now(), end = p.b.length ? p.b[p.b.length - 1][0] : 0;
    for (const x of p.b) q.push({ at: now + DELAY - (end - x[0]), x });
    if (q.length > 60) q = q.slice(-60);
    lastMsg = Date.now();
    setTimeout(() => {
      if (!alive) return;
      ui.stats({ maxL: p.mx[0], maxR: p.mx[1], vmax: p.vm, gmax: p.gm, dist: p.d });
      if (p.la != null) { road.me(p.la, p.lo, p.hd, p.b.length ? p.b[p.b.length - 1][2] : 0); where(p.la, p.lo); }
    }, DELAY);
    clock = { t: end, at: now + DELAY };
    if (talk) dash.querySelector('#talk').hidden = !p.vo && !talk.people.length;
    status();
  });
  const frame = () => {
    const now = performance.now();
    let cur = null;
    while (q.length && q[0].at <= now) cur = q.shift().x;
    if (cur) ui.frame(cur[2], cur[1], cur[3], cur[4]);
    if (clock && Date.now() - lastMsg < 5000) ui.clock((clock.t + now - clock.at) / 1000);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  function status() {
    const p = info, live = Date.now() - lastMsg < 4000;
    $('#lnk').className = 'dot ' + (live ? 'ok' : p && p.active && !staleText(p.updated_at) ? 'mid' : '');
    $('#who').textContent = p ? p.display_name : live ? 'In diretta' : 'Collegamento…';
    dash.classList.toggle('still', !live);
    $('#st').innerHTML = live ? 'In diretta' : !p ? (info === false ? 'Link non valido o condivisione finita.' : 'Aspetto i dati del giro…')
      : !p.active ? 'Ha finito il giro. Il punto sulla mappa è l\'ultimo ricevuto.'
      : staleText(p.updated_at) ? `<span style="color:var(--warn)">${staleText(p.updated_at)}</span>: app chiusa o in secondo piano, schermo spento o niente rete.`
      : `Posizione ogni 10 s · ${ago(p.updated_at)}`;
  }
  const load = async () => {
    const p = await api.followPosition(token).catch(() => undefined);
    if (p === undefined) { if (!lastMsg) $('#st').textContent = 'Connessione assente: riprovo tra poco.'; return; }
    info = p || (info ? { ...info, active: false } : false);
    // senza la diretta (pilota senza rete veloce o app vecchia) la mappa va con la posizione salvata
    if (p && Date.now() - lastMsg > 4000) { road.me(p.lat, p.lon, p.heading, p.speed || 0); ui.frame(p.active ? p.speed || 0 : 0, 0, 0, 0); where(p.lat, p.lon); }
    status();
  };
  load();
  poll = setInterval(load, 10000);
  const tick = setInterval(status, 2000);
  return () => { alive = false; cancelAnimationFrame(raf); clearInterval(poll); clearInterval(tick); unwatch(); talk?.stop(); ro.disconnect(); road.stop(); dash.remove(); };
}
