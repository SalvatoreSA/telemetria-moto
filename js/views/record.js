// Registrazione: preparazione, cruscotto di guida, allarme caduta, salvataggio.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, esc, go, toast, sheet, confirmBox, share, fmt1, fmtInt, fmtDate, fmtDur, fmtKm, staleText, STALE_S, I, isComputer } from '../ui.js';
import { nav, topbar } from '../app.js';
import { Recorder, finishStored, loadCalibration, loadGyroOrder, calibrate, requestMotion, motionNeedsPermission, vibLevel, MountProbe, probeStep, applyProbe } from '../recorder.js';
import { cockpitHTML, cockpitUI, roadMap } from '../cockpit.js';
import { Ghost, ghostRef } from '../ghost.js';
import { realRide } from '../coach.js';
import { idb } from '../idb.js';
import { cumulative, decode, dist, bearing, trimStill } from '../track.js';
import { Narrator, voiceSupported, prime, speak, beep as limitBeep, hush } from '../voice.js';
import { RIDER_COLORS } from '../map.js';
import { startDiag, linkDiag } from '../diag.js';

const PREFS = 'piega_rec_prefs';
const prefs = () => { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } };
const savePrefs = p => localStorage.setItem(PREFS, JSON.stringify({ ...prefs(), ...p }));
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export async function viewRecord(app, { params: [sid] }) {
  const session = sid ? await api.getSession(sid) : null;
  if (sid && (!session || session.ended_at)) { toast('Questa uscita è chiusa.'); return go('#/'); }
  const p = prefs();
  const cal = loadCalibration();
  const loaded = session ? [] : await api.friends().catch(() => null);
  const friends = loaded || [];
  // solo chi compare nell'elenco: niente persone di gruppi lasciati o scelte da un altro account
  // su questo telefono (senza rete l'elenco non si carica e si tengono le scelte salvate)
  let notifyIds = new Set(loaded ? (p.notify || []).filter(id => friends.some(f => f.id === id)) : (p.notify || []));
  const geoOk = 'geolocation' in navigator;
  // computer (puntatore preciso e nessun tocco): niente sensori di movimento né GPS vero, si registra dal telefono
  if (isComputer()) {
    app.innerHTML = `<div class="page">${topbar(session ? 'Uscita di gruppo' : 'Nuovo giro', '#/')}
      <div class="card stack"><h2>Si registra dal telefono</h2>
      <p style="margin:0">Piega misura piega, forze G e posizione con i sensori del telefono fissato al manubrio: un computer non li ha. Apri <b>${esc(location.host + location.pathname)}</b> sul telefono ed entra con lo stesso account.</p>
      <p class="small muted" style="margin:0">Da qui puoi guardare e confrontare i giri, gestire gruppi e condivisioni ${session ? 'e seguire l\'uscita' : ''}.</p>
      <div class="row">${session ? `<a class="btn primary" href="#/uscita/${esc(session.id)}">Segui l'uscita</a>` : ''}<a class="btn" href="#/giri">I tuoi giri</a></div></div>
    </div>${nav('home')}`;
    return;
  }

  // fantasma: i giri veri già fatti; si preparano sul telefono i più recenti (in moto la rete può mancare)
  const past = (await api.myRides().catch(() => [])).filter(realRide);
  const ghostSel = p.ghost === 'off' || past.some(r => r.id === p.ghost) ? p.ghost : 'auto';
  if (past.length && ghostSel !== 'off') setTimeout(() => api.ghostTracks(ghostSel === 'auto' ? past.slice(0, GHOSTS) : past.filter(r => r.id === ghostSel)).catch(() => {}), 1200);

  app.innerHTML = `<div class="page">${topbar(session ? 'Uscita di gruppo' : 'Nuovo giro', '#/')}
    ${session ? `<div class="card"><span class="pill live">In corso</span><h2 style="margin-top:6px">${esc(session.name)}</h2><p class="muted small">${esc(session.groups?.name || '')}: la tua posizione sarà visibile al gruppo per tutta l'uscita e il giro verrà condiviso con il gruppo.</p></div>` : ''}
    ${!geoOk ? '<p class="banner">Questo browser non dà accesso al GPS.</p>' : ''}
    <h3>1. Sensori</h3>
    <div class="card stack">
      <p style="margin:0">Fissa il telefono al manubrio con lo schermo verso di te. <b>Puoi partire subito</b>: Piega si calibra da sola nei primi rettilinei.</p>
      <p class="small muted" style="margin:0">Calibrare qui prende dieci secondi e dà piega, forze G e rilevamento caduta dal primo metro. Moto dritta e ferma, non sul cavalletto laterale, meglio a motore acceso.</p>
      <p class="small muted" id="calInfo" style="margin:0">${cal ? `Ultima calibrazione: ${new Date(cal.at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}. Rifalla se hai spostato il supporto.` : 'Non ancora calibrato: lo faccio in marcia.'}</p>
      <ol class="calsteps" id="calSteps">${calStepsHtml(calState(cal))}</ol>
      <div class="progress" id="calBar" hidden><i></i></div>
      <div class="probe stack" id="probe" hidden>
        <p style="margin:0" id="probeText"></p>
        <div class="progress" id="probeBar"><i></i></div>
        <p class="small" style="margin:0" id="probeRes" hidden></p>
        <div class="row" style="gap:8px"><button class="btn primary" id="probeNext" hidden>Avanti</button><button class="btn" id="probeRetry" hidden>Riprova</button><button class="btn" id="probeSkip">Salta</button></div>
      </div>
      <p class="small" style="margin:0" id="calKnown" ${cal ? '' : 'hidden'}>${cal ? knownText(cal) : ''}</p>
      <button class="btn" id="calBtn">${cal ? 'Ricalibra' : 'Calibra ora'}</button>
      <label class="check"><input type="checkbox" id="diag" ${p.diag !== false ? 'checked' : ''}><span><b>Registrazione diagnostica</b><span class="small muted">Salva anche i dati grezzi di sensori e GPS (circa 6 MB all'ora, sul telefono; si tengono le ultime 6). Attiva di serie: con i dati grezzi un giro si può ricalcolare quando la fusione migliora. Dopo il giro li invii da Impostazioni → Dati diagnostici.</span></span></label>
    </div>
    ${session ? '' : `<h3>2. Posizione e sicurezza</h3>
    <label class="check"><input type="checkbox" id="shareLive" ${p.shareLive ? 'checked' : ''}><span><b>Condividi la posizione live</b><span class="small muted">Ottieni un link da mandare a chi vuoi: vedrà dove sei mentre registri.</span></span></label>`}
    <label class="check" style="margin-top:8px"><input type="checkbox" id="crash" ${p.crash !== false ? 'checked' : ''}><span><b>Rilevamento caduta</b><span class="small muted">Se dopo un urto la moto resta a terra e ferma, il telefono suona e hai 30 secondi per annullare. Poi parte l'avviso ${session ? 'al gruppo' : 'alle persone scelte qui sotto'}, con la tua posizione. Funziona col telefono fissato alla moto; se non hai calibrato, parte appena Piega si è calibrata in marcia.</span></span></label>
    ${session ? '' : `<div id="friendsBox" class="card" style="margin-top:8px">
      <b>Chi avvisare in caso di caduta</b>
      <p class="small muted" style="margin:4px 0 0">Ricevono una notifica con il punto in cui sei. Se condividi la posizione live, anche il link per seguirti.</p>
      ${friends.length ? `<div class="stack" style="margin-top:8px">${friends.map(f => `<label class="row"><input type="checkbox" data-friend="${f.id}" ${notifyIds.has(f.id) ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--accent)"> ${esc(f.display_name)} <span class="muted small">@${esc(f.username)}</span></label>`).join('')}</div>`
        : '<p class="small muted">Qui compaiono i membri dei tuoi gruppi. Crea un gruppo o entra in uno per poter scegliere chi avvisare.</p>'}
    </div>`}
    <h3>${session ? '2' : '3'}. Fantasma</h3>
    ${past.length ? `<label class="f" style="margin-top:4px">Contro chi vai<select id="ghostSel">
      <option value="auto" ${ghostSel === 'auto' ? 'selected' : ''}>Il più veloce dei miei giri su ogni strada</option>
      ${past.slice(0, 20).map(r => `<option value="${r.id}" ${ghostSel === r.id ? 'selected' : ''}>${esc(r.title)} · ${esc(fmtDate(r.started_at, false))}, ${fmtInt(r.distance_m / 1000)} km</option>`).join('')}
      <option value="off" ${ghostSel === 'off' ? 'selected' : ''}>Nessuno</option></select></label>
    <p class="small muted" style="margin:6px 0 0">Quando passi da una strada già fatta, il cruscotto mostra il distacco in secondi, la piega che avevi lì (punta viola sull'arco) e com'è andata ogni curva. Le soste non contano.</p>`
    : '<p class="small muted" style="margin:0">Dal prossimo giro, sulle strade già fatte vedrai il distacco da te stesso e la piega che avevi in ogni curva.</p>'}
    <h3>${session ? '3' : '4'}. Voce nel casco</h3>
    ${voiceSupported() ? `<div class="stack"><label class="f">A fine curva dimmi piega e velocità<select id="vcSel">
      ${[['off', 'Mai'], ['all', 'Ogni curva da 15° in su'], ['best', 'Solo quando faccio un nuovo massimo']].map(([v, t]) => `<option value="${v}" ${(p.voice || 'off') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="f">Fischio se supero<select id="vlSel"><option value="0">Mai</option>${[20, 25, 30, 35, 40, 45, 50].map(v => `<option value="${v}" ${p.limit === v ? 'selected' : ''}>${v}° di piega</option>`).join('')}</select></label>
    ${past.length ? `<label class="check"><input type="checkbox" id="vgSel" ${p.voiceGhost ? 'checked' : ''}><span><b>Dimmi il distacco dal fantasma</b><span class="small muted">Dopo ogni curva fatta insieme: «Guadagni 3 decimi».</span></span></label>` : ''}
    <button class="btn" id="vTest">Prova la voce</button>
    <p class="small muted" style="margin:0">Parla solo a curva finita. Collega il casco o gli auricolari al telefono come per la musica e alza il volume.</p></div>`
    : '<p class="small muted" style="margin:0">Questo browser non sa parlare.</p>'}
    <h3>${session ? '4' : '5'}. Schermo</h3>
    <p class="banner">${isIOS ? 'Su iPhone il browser non registra a schermo spento. L\'app tiene lo schermo acceso da sola; per sicurezza imposta anche Impostazioni → Schermo e luminosità → Blocco automatico → Mai, e collega il telefono alla presa USB della moto. Col telefono in verticale sul supporto conviene attivare anche il blocco rotazione dal Centro di Controllo: il cruscotto resta fermo comunque, ma così iOS non prova nemmeno a girarlo in piega.' : 'Lo schermo resta acceso durante la registrazione: se si spegne o cambi app, la registrazione si ferma. Meglio collegare il telefono alla presa USB della moto.'}</p>
    <button class="btn primary go" id="startBtn" style="margin-top:18px" ${geoOk ? '' : 'disabled'}>Via</button>
    <p class="small muted" style="text-align:center">Per fermare la registrazione tieni premuto il pulsante Stop.</p>
  </div>${nav('home')}`;

  const calBtn = $('#calBtn'), bar = $('#calBar');
  let stopProbe = null;   // "Via" durante i passi dopo la calibrazione: si saltano
  // stato dei tre passi, mostrato passo per passo: cosa è stato rilevato e cosa no
  const steps = calState(null);
  const paint = () => { $('#calSteps').innerHTML = calStepsHtml(steps); };
  calBtn.onclick = async () => {
    const perm = await requestMotion();
    if (perm !== 'granted') { toast(perm === 'unsupported' ? 'Questo dispositivo non ha sensori di movimento.' : 'Permesso per i sensori di movimento negato.'); return; }
    calBtn.disabled = true; bar.hidden = false; calBtn.textContent = 'Non muovere la moto…';
    Object.assign(steps, calState(null), { cal: { run: true } }); paint(); $('#calKnown').hidden = true;
    try {
      const c = await calibrate(3000, f => { bar.firstElementChild.style.width = (f * 100) + '%'; });
      $('#calInfo').textContent = 'Calibrato adesso. Sul cruscotto la piega si vede anche da fermi (col manubrio dritto è l\'inclinazione vera della moto); nei massimi e nel giro salvato conta solo da 10 km/h, perché girando il manubrio il telefono si inclina.';
      steps.cal = { ok: true, vib: c.vib }; paint();
      calBtn.textContent = 'Ricalibra'; bar.hidden = true;
      await probeSteps(c);
    } catch (e) { steps.cal = { ok: false, why: e.message }; paint(); toast(e.message); calBtn.textContent = 'Riprova la calibrazione'; }
    calBtn.disabled = false; bar.hidden = true;
  };
  // Due passi facoltativi dopo la calibrazione: così destra e sinistra sono giuste dal primo metro,
  // invece di impararle nelle prime curve. Ogni passo mostra cosa ha rilevato e aspetta «Avanti»:
  // prima partivano uno dopo l'altro e non si capiva quale fosse andato e quale no.
  async function probeSteps(c) {
    const box = $('#probe'), text = $('#probeText'), pbar = $('#probeBar').firstElementChild, res = $('#probeRes');
    const next = $('#probeNext'), retry = $('#probeRetry'), skip = $('#probeSkip');
    const probe = new MountProbe(c);
    let skipped = false, aborted = false, wake = null;
    const press = k => () => { const w = wake; wake = null; w?.(k); };
    skip.onclick = () => { skipped = true; probe.skip?.(); press('skip')(); };
    next.onclick = press('next'); retry.onclick = press('retry');
    // «Via» salta tutti i passi rimasti, «Salta» solo quello in corso
    stopProbe = () => { aborted = true; skip.onclick(); };
    const prog = f => { pbar.style.width = (f * 100) + '%'; };
    // un passo: ascolta, mostra l'esito, poi «Avanti» (o «Riprova» / «Rifai») o «Salta»
    const step = async (key, say, ok, ms) => {
      for (;;) {
        steps[key] = { run: true }; paint();
        next.hidden = retry.hidden = true; res.hidden = true; text.innerHTML = say; prog(0); pbar.parentElement.hidden = false;
        const r = await probeStep(probe, key, ms, prog);
        if (skipped || !r) { steps[key] = { skipped: true }; paint(); return null; }
        const good = ok(r);
        steps[key] = { ...r, done: true }; paint();
        pbar.parentElement.hidden = true; res.hidden = false;
        res.innerHTML = (key === 'tilt' ? tiltText(r) : barsText(r)).replace(/^([^:]+:)/, '<b>$1</b>');
        next.hidden = !good; retry.hidden = false; retry.textContent = good ? 'Rifai' : 'Riprova';
        const k = await new Promise(w => { wake = w; });
        if (k === 'skip' || skipped) { if (!good) { steps[key] = { skipped: true, tried: r }; paint(); } return good ? r : null; }
        if (k === 'next') return r;
      }
    };
    box.hidden = false;
    let msg = 'Calibrazione fatta';
    try {
      const t = await step('tilt', '<b>Passo 2 di 3 · Inclina la moto verso destra</b> di qualche grado, col <b>manubrio dritto</b> (basta spostare il peso sul piede destro), <b>tienila ferma un attimo</b>, poi torna dritto.',
        r => r.ok, 12000);
      skipped = false;
      if (!aborted) await step('bars', '<b>Passo 3 di 3 · Gira il manubrio tutto a destra, poi tutto a sinistra, poi dritto.</b> Se il telefono non è sul manubrio non cambia niente: va bene lo stesso.',
        () => true, 12000);
      // anche senza l'inclinazione il passo del manubrio dice se il telefono è sullo sterzo
      const sg = applyProbe(c, probe, !t);
      if (sg) msg = sg.yaw ? 'Fatto: destra e sinistra già riconosciute' : 'Fatto: piega già orientata, il resto si impara nei primi metri';
    } finally {
      box.hidden = true; stopProbe = null; toast(msg);
      const k = $('#calKnown'); k.innerHTML = knownText(c); k.hidden = false;
    }
  }
  app.querySelectorAll('[data-friend]').forEach(c => c.onchange = () => {
    c.checked ? notifyIds.add(c.dataset.friend) : notifyIds.delete(c.dataset.friend);
  });
  if ($('#vTest')) $('#vTest').onclick = () => {
    prime('Destra 32, a 68 all\'ora' + ($('#vgSel')?.checked ? '. Guadagni 3 decimi' : ''));
    if (+$('#vlSel').value) setTimeout(limitBeep, 3500);
  };
  $('#startBtn').onclick = async () => {
    stopProbe?.();
    const voice = $('#vcSel')?.value || 'off', limit = +($('#vlSel')?.value || 0), voiceGhost = $('#vgSel') ? $('#vgSel').checked : !!p.voiceGhost;
    // la voce si sblocca solo dentro un tocco: va fatto qui, prima di qualsiasi attesa
    if (voice !== 'off' || limit || voiceGhost) prime();
    const shareLive = !session && $('#shareLive')?.checked;
    const crash = $('#crash').checked, diag = $('#diag').checked;
    // in un'uscita le scelte per i giri in solitaria non sono sullo schermo: restano com'erano
    const ghost = $('#ghostSel')?.value || ghostSel;
    savePrefs({ voice, limit, voiceGhost });
    savePrefs(session ? { crash, diag, ghost } : { shareLive, crash, diag, ghost, notify: [...notifyIds] });
    // su iPhone il permesso per i sensori va chiesto con un tocco
    if (motionNeedsPermission()) await requestMotion();
    // in un'uscita avvisi e posizione vanno al gruppo, come dice la schermata
    startRide(app, { session, shareLive, crash, diag, ghost: past.length ? ghost : 'off', voice: { curves: voice, limit, ghost: voiceGhost }, notifyIds: session ? [] : [...notifyIds] });
  };
}

function vibText(v) {
  const l = vibLevel(v);
  return l === 'low' ? '<span style="color:var(--ok)">●</span> Vibrazioni del supporto: basse.'
    : l === 'mid' ? '<span style="color:var(--warn)">●</span> Vibrazioni del supporto: medie. Vanno bene; un supporto con smorzatore migliora la precisione della piega.'
    : '<span style="color:var(--bad)">●</span> Vibrazioni del supporto: alte. La piega sarà meno precisa e le vibrazioni forti possono danneggiare la fotocamera del telefono: meglio un supporto rigido con smorzatore.';
}

// Calibrazione in tre passi, ognuno col suo esito. Lo stato viene da quel che la calibrazione salvata
// ricorda (cal.probe: tutti i tentativi dei passi) o dai passi appena fatti.
function calState(cal) {
  const last = k => cal?.probe?.tries?.filter(t => t.k === k).pop() || null;
  const st = k => { const t = last(k); return t ? { ...t, done: true } : cal?.probe ? { skipped: true } : null; };
  return { cal: cal ? { ok: true, vib: cal.vib, at: cal.at } : null, tilt: st('tilt'), bars: st('bars') };
}
const ICON = { ok: '<span class="cs-i ok">✓</span>', no: '<span class="cs-i no">✗</span>', skip: '<span class="cs-i">–</span>', run: '<span class="cs-i run">…</span>', todo: '<span class="cs-i">○</span>' };
function calStepsHtml(s) {
  const row = (n, title, icon, text) => `<li><div class="cs-head">${icon}<b>${n}. ${title}</b></div>${text ? `<p class="small muted">${text}</p>` : ''}</li>`;
  const one = (x, fmt, isOk) => !x ? [ICON.todo, ''] : x.run ? [ICON.run, 'In corso…'] : x.skipped ? [ICON.skip, x.tried ? `Saltato. ${fmt(x.tried)}` : 'Saltato: si impara in marcia.'] : [isOk(x) ? ICON.ok : ICON.no, fmt(x)];
  const c = s.cal;
  const cRow = !c ? [ICON.todo, ''] : c.run ? [ICON.run, 'In corso…'] : c.ok ? [ICON.ok, c.vib != null ? vibText(c.vib) : 'Fatto.'] : [ICON.no, esc(c.why || 'Non riuscita.')];
  return row(1, 'Moto dritta e ferma', ...cRow)
    + row(2, 'Inclina a destra', ...one(s.tilt, tiltText, x => x.ok))
    + row(3, 'Gira il manubrio', ...one(s.bars, barsText, x => x.moved));
}
const f1 = v => String(Math.round(v * 10) / 10).replace('.', ',');
function tiltText(r) {
  if (r.ok) return `Rilevato: moto inclinata di ${f1(r.deg)}° a destra (il giroscopio ha visto ${f1(Math.abs(r.rollDeg))}°). La piega sa già qual è la destra.`;
  if (r.why === 'left') return 'Non va: la moto si è inclinata a sinistra. Va inclinata a destra.';
  if (r.why === 'unclear') return `Non chiaro: il giroscopio ha visto ${f1(Math.abs(r.rollDeg ?? 0))}° contro ${f1(r.peak ?? 0)}° dell'inclinazione. Forse la moto si è mossa: riprova con calma.`;
  return 'Non rilevato: nessuna inclinazione tenuta ferma (serve almeno 3°, tenuta un attimo).';
}
function barsText(b) {
  if (!b.moved) return 'Nessuna rotazione vista: il telefono non è sullo sterzo, oppure il manubrio non si è girato. Va bene lo stesso.';
  if (b.steer) return `Rilevato: telefono sullo sterzo (gira attorno a un asse inclinato di ${f1(Math.abs(b.axis))}°, come l'asse di sterzo). Nelle curve lente l'app toglie l'inclinazione dovuta al manubrio girato.`;
  return `Rotazione vista attorno a un asse quasi verticale (${f1(Math.abs(b.axis))}°): il telefono non sembra sullo sterzo.`;
}
// cosa sa l'app dopo la calibrazione (versi e sterzo), in parole
function knownText(cal) {
  const s = cal.signs || {}, yes = '<span style="color:var(--ok)">sì</span>', later = '<span style="color:var(--warn)">si impara in marcia</span>';
  return `Destra e sinistra della piega: ${s.roll ? yes : later} · Verso di sterzata e frenate: ${s.yaw && s.long ? yes : later} · Telefono sullo sterzo: ${cal.steer == null ? 'si scopre alle prime soste' : cal.steer ? 'sì' : 'no'}`;
}

// --------------------------------------------------------------- cruscotto
let wakeLock = null, keepOn = false, keepVideo = null;
// Su iPhone, nelle app aggiunte alla Home, il blocco dello schermo del browser non sempre funziona
// (fino a iOS 18.4): in aggiunta si riproduce in loop un video muto e minuscolo, che tiene
// acceso lo schermo come quando si guarda un video.
function videoAwake(on) {
  if (!isIOS) return;
  if (on) {
    if (!keepVideo) {
      keepVideo = document.createElement('video');
      keepVideo.muted = true; keepVideo.loop = true; keepVideo.playsInline = true;
      keepVideo.setAttribute('muted', ''); keepVideo.setAttribute('playsinline', '');
      keepVideo.className = 'keepawake'; keepVideo.src = 'vendor/keepawake.mp4';
      document.body.appendChild(keepVideo);
    }
    keepVideo.play().catch(() => {});
  } else if (keepVideo) { keepVideo.pause(); keepVideo.remove(); keepVideo = null; }
}
// true se lo schermo resta acceso; il sistema può revocarlo (batteria scarica, cambio app): si richiede
async function keepAwake() {
  keepOn = true;
  videoAwake(true);
  if (!('wakeLock' in navigator)) return isIOS;
  if (wakeLock && !wakeLock.released) return true;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { if (keepOn && document.visibilityState === 'visible') setTimeout(keepAwake, 1000); });
    return true;
  } catch { return false; }
}
function releaseAwake() { keepOn = false; videoAwake(false); try { wakeLock && wakeLock.release(); } catch {} wakeLock = null; }

// Orientamento fermo durante il giro. In piega forte il telefono "crede" di essere stato girato e il
// sistema ruota lo schermo. Dove il browser lo permette (Android, app installata o a tutto schermo)
// l'orientamento si blocca davvero; dove non si può (iPhone) il cruscotto viene ruotato al contrario
// dello schermo, così resta com'era alla partenza rispetto al telefono. I sensori non cambiano:
// leggono sempre gli assi del telefono, qualunque sia il verso dello schermo.
// window.orientation (o screen.orientation.angle) dice di quanti gradi il telefono è girato in senso
// antiorario rispetto alla partenza: il sistema ha allora girato il contenuto dello stesso angolo in
// senso orario rispetto al telefono, e per rimetterlo com'era lo si gira in senso antiorario,
// cioè rotate(-angolo) in CSS. Prima window.orientation: su iPhone è il valore storico e sicuro.
const screenAngle = () => {
  const a = typeof window.orientation === 'number' ? window.orientation : screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : 0;
  return ((Math.round(a / 90) * 90) % 360 + 360) % 360;
};
export function holdOrientation(dash) {
  const a0 = screenAngle();
  let locked = false, last = -1, t1 = null, t2 = null;
  const apply = () => {
    // sempre dall'angolo vero: se il blocco tiene l'angolo non cambia; se il browser dice di aver
    // bloccato ma lo schermo gira lo stesso, il cruscotto viene comunque ruotato al contrario
    const d = (screenAngle() - a0 + 360) % 360;
    const W = window.innerWidth, H = window.innerHeight, side = d === 90 || d === 270;
    const w = side ? H : W, h = side ? W : H;
    dash.classList.remove('rot90', 'rot180', 'rot270');
    if (d) {
      dash.classList.add('rot' + d);
      dash.style.width = w + 'px'; dash.style.height = h + 'px';
      dash.style.transform = `translate(-50%, -50%) rotate(${-d}deg)`;
    } else dash.style.width = dash.style.height = dash.style.transform = '';
    dash.classList.toggle('land', w > h && h <= 560);
    if (d !== last) { last = d; dash.dispatchEvent(new Event('dashrotate')); }
  };
  const later = () => { apply(); clearTimeout(t1); clearTimeout(t2); t1 = setTimeout(apply, 150); t2 = setTimeout(apply, 600); };
  apply();
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', later);
  screen.orientation?.addEventListener?.('change', later);
  try {
    const p = screen.orientation?.lock?.(screen.orientation.type);
    if (p && p.then) p.then(() => { locked = true; }, () => {});
  } catch {}
  return () => {
    window.removeEventListener('resize', apply);
    window.removeEventListener('orientationchange', later);
    screen.orientation?.removeEventListener?.('change', later);
    clearTimeout(t1); clearTimeout(t2);
    if (locked) try { screen.orientation.unlock(); } catch {}
  };
}

// Notifica di allarme arrivata mentre si guida (per esempio da chi ti ha scelto tra le persone
// da avvisare): si mostra sul cruscotto, che copre il resto dell'app.
export async function dashNotice(n) {
  const dash = document.querySelector('.dash:not(.follow)'), box = dash && dash.querySelector('#dnote');
  if (!box) return false;
  // allarme di un compagno dell'uscita: lo mostra già la vista del gruppo (una volta sola)
  const id = (n.url || '').split('/').pop();
  if (dash._grp && await dash._grp.hasAlert(id)) return true;
  const bad = /caduta/i.test(n.title || '');
  box.classList.toggle('ok', !bad);
  box.hidden = false;
  box.innerHTML = `<b>${esc(n.title || 'Avviso')}</b><span>${esc(n.body || '')}</span><span class="row"><button class="btn sm" id="dnOk">Ho visto</button></span>`;
  box.querySelector('#dnOk').onclick = () => { box.hidden = true; };
  if (bad) { try { navigator.vibrate && navigator.vibrate([600, 200, 600, 200, 600]); } catch {} }
  return true;
}

export async function startRide(app, { session, shareLive, crash, diag, notifyIds, resume, ghost = 'off', voice = null, followToken: prevToken }) {
  // ripresa dopo un'interruzione: stesso link, così chi ti segue non lo perde
  const followToken = shareLive ? prevToken || crypto.randomUUID() : null;
  const dash = document.createElement('div');
  const ghosts = ghost === 'off' ? null : ghostRider(ghost);
  dash.className = 'dash' + (session ? ' has-grp' : '') + (ghosts ? ' has-gh' : '');
  dash.innerHTML = cockpitHTML({
    mode: session ? 'Gruppo' : 'Solo', ghost: !!ghosts,
    bar: `<span><i class="dot" id="gpsDot"></i><span id="gpsTxt">Cerco GPS…</span></span><span class="num" id="clock">0:00</span><span id="liveTxt"><span class="pill" id="gpsOnly" hidden>Solo GPS</span> ${session || followToken ? '<span class="pill live">Live</span>' : ''}</span>`,
    acts: `${followToken ? `<button class="btn sm" id="shareLink">${I.share} Link</button>` : ''}<button class="hold" id="stop"><i></i><span>Tieni premuto per fermare</span></button>`,
  });
  document.body.appendChild(dash);
  const releaseOrient = holdOrientation(dash);
  if (!(await keepAwake())) toast(isIOS ? 'Lo schermo potrebbe spegnersi: imposta Blocco automatico su Mai.' : 'Lo schermo potrebbe spegnersi: allunga lo spegnimento automatico nelle impostazioni.', 6000);
  // Interruzioni: con lo schermo spento o l'app in secondo piano il telefono ferma tutto (GPS,
  // sensori, rilevamento caduta, posizione live). Al ritorno lo si dice al pilota.
  let beat = Date.now(), hiddenAt = null;
  const onVis = () => {
    rec.diag && rec.diag.event('vis', document.visibilityState);
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 10000 && rec.running) interrupted(Date.now() - hiddenAt);
    hiddenAt = null; beat = Date.now();
    if (rec.running) keepAwake();
  };
  function interrupted(ms) {
    rec.diag && rec.diag.event('gap', ms);
    const len = ms < 90000 ? Math.round(ms / 1000) + ' s' : Math.round(ms / 60000) + ' min';
    const nb = dash.querySelector('#dnote');
    // non si copre un avviso importante (allarme di un amico): basta un messaggio breve
    if (!nb || (!nb.hidden && !nb.classList.contains('ok'))) { toast(`Registrazione ferma per ${len}`, 5000); return; }
    nb.classList.add('ok'); nb.hidden = false;
    nb.innerHTML = `<b>Registrazione ferma per ${len}</b><span>Lo schermo si è spento o Piega era in secondo piano: in quel tratto niente dati${crash ? ' e niente rilevamento caduta' : ''}${session || followToken ? ', e la tua posizione non è arrivata a chi ti segue' : ''}. Tieni Piega aperta sul supporto.</span><span class="row"><button class="btn sm" id="gapOk">Ok</button></span>`;
    nb.querySelector('#gapOk').onclick = () => { nb.hidden = true; };
    try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch {}
  }
  document.addEventListener('visibilitychange', onVis);

  let yawKnown = false, maxL = 0, maxR = 0, vmax = 0, gmax = 0, distM = 0, last = null, lastLive = 0, lastLivePos = null, gyroGen = 0, lastMap = -1e9, lastFeed = 0, feedBuf = [];
  // massimi come a fine giro (stats in track.js): valore tenuto per 3 campioni di fila (0,3 s),
  // piega solo sopra i 10 km/h. Un picco di un solo campione non è una piega
  const recent = [];
  // voce nel casco (js/voice.js): solo se scelta
  const newVoice = () => voice && (voice.curves !== 'off' || voice.limit || voice.ghost) ? new Narrator(voice) : null;
  let nar = newVoice();
  const peaks = (s, ys) => {
    const l = s.s > 10 ? s.l * ys : 0;
    recent.push({ l, g: Math.abs(s.gx) }); if (recent.length > 3) recent.shift();
    if (recent.length < 3) return;
    maxL = Math.max(maxL, Math.min(...recent.map(p => Math.max(0, -p.l))));
    maxR = Math.max(maxR, Math.min(...recent.map(p => Math.max(0, p.l))));
    gmax = Math.max(gmax, Math.min(...recent.map(p => p.g)));
  };
  // valori del cruscotto, mappa (sempre: la forma della strada davanti) e, con il link, chi ti segue
  const ui = cockpitUI(dash), el = ui.el;
  const road = roadMap(dash.querySelector('#road'));
  const feed = followToken ? api.cockpitFeed(followToken) : null;
  // registrazione diagnostica: copia dei dati grezzi (calibrazione letta adesso, prima che il
  // registratore la aggiorni)
  const diagLog = diag ? await startDiag({ crash, resumed: !!resume, group: !!session, cal: loadCalibration(), gyro: loadGyroOrder() }).catch(() => null) : null;
  const rec = new Recorder({
    diag: diagLog,
    crashDetection: crash,
    onSample: (s, r) => {
      if (!last) last = s; else if (s.t !== last.t) { const dt = (s.t - last.t) / 1000; distM += dt < 5 ? ((s.s + last.s) / 2 / 3.6) * dt : dist(last.la, last.lo, s.la, s.lo); last = s; }
      // appena il telefono capisce il proprio verso, i massimi già raccolti vanno scambiati
      if (!yawKnown && r.sYaw.known) { yawKnown = true; if (r.sYaw.value === -1) { [maxL, maxR] = [maxR, maxL]; if (nar) nar.max = { l: nar.max.r, r: nar.max.l }; } recent.length = 0; }
      // ordine degli assi del giroscopio corretto durante il giro: piega e G di prima erano sbagliate
      if (r.gyroGen !== gyroGen) { gyroGen = r.gyroGen; maxL = maxR = gmax = 0; recent.length = 0; yawKnown = r.sYaw.known; nar = newVoice(); }
      const lean = r.liveLean();  // anche da fermi; i massimi usano s.l (da 10 km/h)
      ui.frame(s.s, lean, s.gx, s.gy);
      peaks(s, 1);
      vmax = Math.max(vmax, s.s);
      ui.stats({ maxL, maxR, vmax, gmax, dist: distM });
      ui.clock(s.t / 1000);
      // mappa: una volta al secondo (il GPS non va più veloce)
      const gs = ghosts && ghosts.me(s, r.heading);
      if (gs) ui.ghost(gs, r.sYaw.known);
      const vo = nar && nar.update(s, r.sYaw.known, gs);
      if (vo?.beep) limitBeep();
      if (vo?.say && !document.querySelector('.alarm')) speak(vo.say);
      if (s.t - lastMap >= 1000) { lastMap = s.t; road.me(s.la, s.lo, r.heading, s.s); if (gs) road.ghost(gs.on ? gs.pos : null, gs.heading); }
      grp && grp.me(s, r);
      // chi segue il link vede il cruscotto: 10 istanti al secondo, mandati a pacchetti ogni secondo
      if (feed) {
        feedBuf.push([Math.round(s.t), Math.round(lean * 10) / 10, Math.round(s.s), Math.round(s.gx * 100) / 100, Math.round(s.gy * 100) / 100]);
        if (s.t - lastFeed >= 1000) {
          lastFeed = s.t;
          if (feed.watchers) feed.send({ b: feedBuf, mx: [Math.round(maxL * 10) / 10, Math.round(maxR * 10) / 10], vm: Math.round(vmax), gm: Math.round(gmax * 100) / 100, d: Math.round(distM), la: s.la, lo: s.lo, hd: r.heading == null ? null : Math.round(r.heading), ok: !!(r.sensorsActive && r.cal) });
          feedBuf = [];
        }
      }
      const go1 = r.autoProgress, pill = el('gpsOnly');
      pill.hidden = r.sensorsActive && !!r.cal;
      if (!pill.hidden) {
        pill.textContent = go1 ? `Mi calibro ${go1[0]}/${go1[1]}` : 'Solo GPS';
        pill.title = go1 ? 'Vai dritto per qualche secondo: poi compaiono piega e forze G' : 'Sensori di movimento non attivi: niente piega, forze G e rilevamento caduta';
      }
      // posizione live: ogni 10 s durante le uscite, ogni 15 s in solitaria
      const now = Date.now();
      if ((session || followToken) && now - lastLive > (session ? 10000 : 15000)) {
        lastLive = now; lastLivePos = s;
        diagLog && diagLog.cost('live', 0);
        api.pushPosition({ lat: s.la, lon: s.lo, speed: s.s, heading: r.heading, session_id: session?.id || null, follow_token: followToken, notify_ids: notifyIds || [] });
      }
    },
    onState: st => {
      if (st.autocal) { toast(st.autocal === 'new' ? 'Calibrato: da adesso misuro la piega' : 'Il telefono si è spostato: mi sono ricalibrato', 4000); return; }
      const acc = st.accuracy;
      if (st.gpsError) { el('gpsDot').className = 'dot'; el('gpsTxt').textContent = st.gpsError; return; }
      if (acc != null) {
        el('gpsDot').className = 'dot ' + (acc <= 10 ? 'ok' : acc <= 30 ? 'mid' : '');
        el('gpsTxt').textContent = acc > 50 ? 'GPS debole' : `GPS ±${Math.round(acc)} m`;
      }
    },
    onCrash: () => crashAlarm({ rec, session, notifyIds, followToken }),
  });
  // compagni dell'uscita: dove sono, quanto distano, allarmi
  const grp = session ? groupTracker(dash, session, road) : null;
  dash._grp = grp;
  await rec.start(resume);
  if (resume && rec.samples.length) {
    // riparte dai valori già registrati (piega col verso provvisorio, come fa il cruscotto)
    const sm = rec.samples;
    distM = cumulative(sm)[sm.length - 1];
    last = sm[sm.length - 1];
    yawKnown = rec.sYaw.known;
    for (const p of sm) {
      peaks(p, p.ys && p.ys !== rec.sYaw.value ? -1 : 1);
      vmax = Math.max(vmax, p.s);
    }
  }
  if (diagLog) { diagLog.meta.rideT0 = rec.t0; diagLog.flush(); }
  // battito ogni secondo: se la pagina è rimasta ferma senza che il sistema lo dicesse (succede su
  // Android) lo si scopre qui; e se il GPS tace da qualche secondo, l'indicatore lo mostra
  const heart = setInterval(() => {
    const now = Date.now();
    if (now - beat > 15000 && document.visibilityState === 'visible' && !hiddenAt) interrupted(now - beat);
    beat = now;
    const quiet = rec.lastFix ? performance.now() - rec.lastFix.t : 0;
    if (quiet > 6000) { el('gpsDot').className = 'dot'; el('gpsTxt').textContent = `GPS perso da ${quiet < 90000 ? Math.round(quiet / 1000) + ' s' : Math.round(quiet / 60000) + ' min'}`; }
  }, 1000);
  await idb.setMeta('rec', { t0: rec.t0, active: true, session_id: session?.id || null, shareLive, crash, diag: !!diag, notifyIds, followToken, ghost, voice });

  if (followToken) el('shareLink').onclick = () => share({ title: 'Dove sono', text: `Segui il mio giro in moto su Piega`, url: location.origin + location.pathname + '#/segui/' + followToken });

  // Stop: tenere premuto 1,5 s per evitare tocchi accidentali con i guanti
  const stopBtn = el('stop'), fill = stopBtn.querySelector('i');
  let holdT = null, holdStart = 0, raf = null, finishing = false;
  const anim = () => { const k = Math.min(1, (performance.now() - holdStart) / 1500); fill.style.transform = `scaleX(${k})`; if (k < 1) raf = requestAnimationFrame(anim); };
  // con due dita (o due tocchi coi guanti) il timer precedente va annullato, se no resta attivo
  const down = e => { e.preventDefault(); if (finishing) return; clearTimeout(holdT); cancelAnimationFrame(raf); holdStart = performance.now(); anim(); holdT = setTimeout(finish, 1500); };
  const up = () => { clearTimeout(holdT); cancelAnimationFrame(raf); fill.style.transform = 'scaleX(0)'; };
  stopBtn.addEventListener('pointerdown', down);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => stopBtn.addEventListener(ev, up));

  async function finish() {
    if (finishing) return;
    finishing = true;
    up();
    hush();
    clearInterval(heart);
    const { t0, samples, quality } = await rec.stop();
    grp && grp.stop();
    road.stop();
    feed && feed.stop();
    releaseAwake();
    releaseOrient();
    document.removeEventListener('visibilitychange', onVis);
    if (session || followToken) api.stopPosition().catch(() => {});
    dash.remove();
    await saveDialog({ t0, samples, session, quality, ghost: ghosts && ghosts.summary() });
  }
}

// --------------------------------------------------------------- compagni durante il giro
// Sulla mappa del cruscotto (la stessa di quando si va da soli) e, sopra la mappa, i più vicini
// con distanza e freccia rispetto a dove stai andando.
function groupTracker(dash, session, road) {
  const q = sel => dash.querySelector(sel);
  let members = [], rows = [], alerts = [], mine = null, heading = null, lastDraw = 0;
  const colorOf = {}, warned = new Set(), quiet = new Set();
  api.groupMembers(session.group_id).then(m => {
    members = m; m.forEach((x, i) => { colorOf[x.user_id] = RIDER_COLORS[i % RIDER_COLORS.length]; }); draw();
  }).catch(() => {});
  const nameOf = p => p.profiles?.display_name || members.find(m => m.user_id === p.user_id)?.profiles?.display_name || 'Compagno';
  const kmTxt = m => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${fmt1(m / 1000)} km`;
  const arrow = deg => `<svg class="arrow" viewBox="0 0 24 24" style="transform:rotate(${Math.round(deg)}deg)" aria-hidden="true"><path d="M12 2l7 18-7-4-7 4z" fill="currentColor"/></svg>`;

  function draw() {
    const now = Date.now();
    const list = rows.map(p => {
      const d = mine ? dist(mine.la, mine.lo, p.lat, p.lon) : null;
      const b = mine ? bearing(mine.la, mine.lo, p.lat, p.lon) : null;
      return { p, d, rel: b == null ? null : b - (heading ?? 0), age: (now - new Date(p.updated_at)) / 1000 };
    }).sort((a, b) => (a.d ?? 1e12) - (b.d ?? 1e12));
    // allarmi: banner grande, vibrazione una volta per allarme
    const al = alerts[0];
    const box = q('#dalert');
    if (al) {
      const d = mine && al.lat != null ? dist(mine.la, mine.lo, al.lat, al.lon) : null;
      box.hidden = false;
      box.innerHTML = `<b>⚠️ ${esc(al.profiles?.display_name || 'Un compagno')} potrebbe essere caduto</b><span>${d != null ? kmTxt(d) + ' da te · ' : ''}${new Date(al.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</span>
        <span class="row">${al.lat != null ? `<button class="btn sm" id="alSee">Vedi sulla mappa</button><a class="btn sm primary" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${al.lat},${al.lon}">Portami lì</a>` : ''}</span>`;
      const see = q('#alSee');
      if (see) see.onclick = () => road.overview([[al.lat, al.lon]]);
      if (!warned.has(al.id)) {
        warned.add(al.id);
        try { navigator.vibrate && navigator.vibrate([600, 200, 600, 200, 600]); } catch {}
      }
    } else box.hidden = true;
    // compagno che smette di mandare la posizione mentre andava (app chiusa, schermo spento, batteria,
    // niente rete): lo si dice una volta, finché non torna a farsi sentire
    for (const { p, d, age } of list) {
      if (age < STALE_S) { quiet.delete(p.user_id); continue; }
      if (age < 60 || (p.speed || 0) < 10 || quiet.has(p.user_id)) continue;
      quiet.add(p.user_id);
      const nb = q('#dnote');
      if (!nb || !nb.hidden) continue;
      nb.classList.add('ok'); nb.hidden = false;
      nb.innerHTML = `<b>${esc(nameOf(p))} ${staleText(p.updated_at)}</b><span>Stava andando a ${fmtInt(p.speed)} km/h${d != null ? `, ultima posizione a ${kmTxt(d)} da te` : ''}. Può avere l'app chiusa o lo schermo spento, o essere senza rete.</span><span class="row"><button class="btn sm" id="qSee">Vedi sulla mappa</button><button class="btn sm" id="qOk">Ok</button></span>`;
      nb.querySelector('#qOk').onclick = () => { nb.hidden = true; };
      nb.querySelector('#qSee').onclick = () => { nb.hidden = true; road.overview([[p.lat, p.lon]]); };
      try { navigator.vibrate && navigator.vibrate(200); } catch {}
    }
    // i tre più vicini sopra la mappa; gli altri solo sulla mappa
    const top = list.slice(0, 3);
    q('#glist').innerHTML = top.map(({ p, d, rel, age }) => `<div class="gitem${age > STALE_S ? ' stale' : ''}" style="--c:${colorOf[p.user_id] || '#fff'}">
        <span class="marker-dot" style="background:${colorOf[p.user_id] || '#fff'}"></span><b>${esc(nameOf(p))}</b>
        <span class="gd">${rel != null ? arrow(rel) : ''}${d != null ? kmTxt(d) : '–'}</span></div>`).join('')
      + (list.length > 3 ? `<div class="gitem more">+${list.length - 3}</div>` : '')
      + (!list.length ? '<div class="gitem none">Nessun compagno in giro</div>' : '');
    road.others(list.map(({ p, age }) => ({ id: p.user_id, lat: p.lat, lon: p.lon, color: colorOf[p.user_id] || '#fff', name: nameOf(p), stale: age > STALE_S })));
  }

  const load = async () => {
    const [pos, al] = await Promise.all([api.sessionPositions(session.id).catch(() => null), api.sessionAlerts(session.id).catch(() => null)]);
    if (pos) rows = pos.filter(p => p.user_id !== me.id);
    if (al) alerts = al.filter(a => a.user_id !== me.id);
    draw();
  };
  load();
  const timer = setInterval(load, 10000);
  return {
    async hasAlert(id) { await load(); return alerts.some(a => a.id === id); },
    me(s, r) {
      mine = s; if (r.heading != null && s.s > 8) heading = r.heading;
      if (Date.now() - lastDraw > 2000) { lastDraw = Date.now(); draw(); }
    },
    stop() { clearInterval(timer); },
  };
}

// --------------------------------------------------------------- fantasma
// Porta al cuore del confronto (js/ghost.js) i giri che passano dalla zona in cui si è: alla partenza
// e poi, se non si sta seguendo nessuno, ogni 5 km. Tutto in sottofondo: se la rete manca valgono i
// giri già sul telefono, e senza giri la riga del cruscotto lo dice.
const GHOSTS = 6;
function ghostRider(sel) {
  const g = new Ghost(), asked = new Set();
  // null finché l'elenco non arriva: il cruscotto parte comunque subito
  let past = null, from = null, busy = false, again = 0;
  api.myRides().catch(() => []).then(l => { past = l.filter(r => realRide(r) && (sel === 'auto' || r.id === sel)); });
  const PAD = 0.003;  // circa 300 m
  async function pick(s) {
    const near = past.filter(r => !asked.has(r.id) && r.min_lat != null && s.la > r.min_lat - PAD && s.la < r.max_lat + PAD && s.lo > r.min_lon - PAD && s.lo < r.max_lon + PAD).slice(0, GHOSTS);
    if (!near.length) return;
    busy = true;
    try {
      for (const t of await api.ghostTracks(near)) {
        asked.add(t.id);
        // un giro per volta, lasciando respirare il cruscotto (circa 30 ms l'uno)
        await new Promise(res => setTimeout(res, 60));
        const samples = decode(t.track);
        if (samples.length > 100) g.add(ghostRef({ id: t.id, title: t.title, started_at: t.started_at, samples }));
      }
    } catch (e) { console.warn('fantasma', e); }
    busy = false;
    // qualcuno non è arrivato (rete assente): si riprova tra mezzo minuto
    again = near.some(r => !asked.has(r.id)) ? s.t + 30000 : 0;
  }
  return {
    me(s, heading) {
      const st = g.update(s, heading);
      if (past && !busy && !st.on && (!from || (again && s.t > again) || dist(from.la, from.lo, s.la, s.lo) > 5000)) { from = s; pick(s); }
      if (busy || !past) st.searching = true;
      return st;
    },
    summary: () => g.summary(),
  };
}
function ghostSummary(g) {
  const t = Math.abs(g.gap);
  return `<p style="margin:0"><b class="num" style="font-size:22px">${t < 60 ? fmt1(t) + ' s' : fmtDur(t)}</b> di ${g.gap >= 0 ? 'vantaggio' : 'ritardo'} sul fantasma in ${fmtKm(g.meters)} km di strada in comune, soste escluse${g.curves ? `. Più svelto in ${g.faster} curve su ${g.curves}` : ''}.</p>`;
}

async function saveDialog({ t0, samples, session, quality = null, ghost = null }) {
  // si preme «Via» prima di casco e guanti: i minuti fermi in testa e in coda non fanno parte del giro
  const recT0 = t0, tr = trimStill(samples);
  samples = tr.samples; t0 += tr.cut;
  const cutMin = Math.round((tr.cut + tr.tail) / 60000);
  // le moto del garage (anche senza rete: ultime lette); si parte da quella dell'ultimo giro
  const bikes = await Promise.race([api.garage().catch(() => []), new Promise(r => setTimeout(r, 1500, []))]);
  const lastBike = localStorage.getItem('piega_bike');
  if (samples.length < 20) {
    await idb.clearChunks(); await idb.delMeta('rec');
    toast('Giro troppo corto: non salvato.');
    return go('#/');
  }
  const d = new Date(t0);
  const defTitle = session ? session.name : `Giro del ${d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}`;
  sheet(`<form id="sv" class="stack"><h2>Salva il giro</h2>
    ${ghost ? ghostSummary(ghost) : ''}
    <label class="f">Titolo<input type="text" id="tt" maxlength="100" value="${esc(defTitle)}"></label>
    ${session ? '<p class="small muted">Il giro sarà visibile a tutto il gruppo.</p>' : `<label class="f">Chi può vederlo<select id="vis"><option value="private">Solo io (posso condividerlo dopo)</option><option value="public">Pubblico: chiunque lo trova in Esplora</option></select></label>`}
    ${bikes.length ? `<label class="f">Moto<select id="bk">${bikes.map((b, i) => `<option value="${b.id}" ${lastBike === b.id || (!bikes.some(x => x.id === lastBike) && lastBike !== 'none' && !i) ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}<option value="" ${lastBike === 'none' ? 'selected' : ''}>Nessuna di queste</option></select></label>` : ''}
    ${cutMin ? `<p class="small muted" style="margin:0">Ho tolto ${cutMin} ${cutMin === 1 ? 'minuto' : 'minuti'} da fermo all'inizio e alla fine.</p>` : ''}
    <div class="row"><button type="button" class="btn danger" id="drop">Scarta</button><button class="btn primary grow">Salva</button></div></form>`,
    (el, close) => {
      el.querySelector('#drop').onclick = async () => {
        if (!(await confirmBox('Scartare il giro? Non si potrà recuperare.', 'Scarta', true))) return;
        await idb.clearChunks(); await idb.delMeta('rec'); close(); go('#/');
      };
      el.querySelector('#sv').onsubmit = async e => {
        e.preventDefault();
        const id = crypto.randomUUID();
        const ride = { id, t0, samples, quality, title: el.querySelector('#tt').value.trim() || defTitle,
          visibility: session ? 'private' : el.querySelector('#vis').value, group_id: session?.group_id, session_id: session?.id, bike_id: el.querySelector('#bk')?.value || null };
        if (bikes.length) localStorage.setItem('piega_bike', ride.bike_id || 'none');
        el.querySelector('button.primary').disabled = true;
        await api.saveRide(ride);
        await linkDiag(recT0, id, ride.title).catch(() => {});
        await idb.clearChunks(); await idb.delMeta('rec');
        close();
        toast(navigator.onLine ? 'Giro salvato' : 'Salvato sul telefono: verrà caricato appena c\'è rete.');
        // la pagina del giro si apre già col confronto contro il fantasma (rides.js)
        if (ghost && ghost.refs.length === 1) sessionStorage.setItem('piega_cmp', id + '|' + ghost.refs[0]);
        go('#/giro/' + id);
      };
    }, { modal: true });
}

// Registrazione interrotta (pagina chiusa, telefono riavviato): si recupera.
// Restituisce true se c'è una registrazione in corso o da riprendere.
export async function checkInterrupted() {
  if (document.querySelector('.dash:not(.follow)')) return true;
  const meta = await idb.getMeta('rec').catch(() => null);
  if (!meta || !meta.active) return false;
  const chunks = await idb.allChunks();
  const n = chunks.reduce((s, c) => s + c.length, 0);
  if (!n) { await idb.delMeta('rec'); return false; }
  // se non si riprende, la posizione live di quel giro va spenta
  const stopLive = () => { if (meta.shareLive || meta.session_id) api.stopPosition().catch(() => {}); };
  sheet(`<h2>Registrazione interrotta</h2><p>C'è un giro iniziato il ${new Date(meta.t0).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })} che non è stato fermato.</p>
    <div class="stack"><button class="btn primary" id="res">Riprendi a registrare</button><button class="btn" id="sav">Fermalo e salvalo</button><button class="btn danger" id="dis">Scartalo</button></div>`,
    (el, close) => {
      el.querySelector('#res').onclick = async () => {
        close();
        if (meta.voice) prime();
        const session = meta.session_id ? await api.getSession(meta.session_id).catch(() => null) : null;
        startRide(document.querySelector('#app'), { session: session && !session.ended_at ? session : null, shareLive: meta.shareLive, crash: meta.crash !== false, diag: !!meta.diag, ghost: meta.ghost, voice: meta.voice, notifyIds: meta.notifyIds || [], followToken: meta.followToken, resume: true });
      };
      el.querySelector('#sav').onclick = async () => {
        close(); stopLive();
        const session = meta.session_id ? await api.getSession(meta.session_id).catch(() => null) : null;
        saveDialog({ t0: meta.t0, samples: finishStored(chunks.flat()), session });
      };
      el.querySelector('#dis').onclick = async () => {
        if (!(await confirmBox('Scartare il giro interrotto?', 'Scarta', true))) return;
        await idb.clearChunks(); await idb.delMeta('rec'); close(); stopLive();
      };
    });
  return true;
}

// --------------------------------------------------------------- allarme caduta
function beep(ctx) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.25;
  o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.25);
}

export function crashAlarm({ rec, session, notifyIds, followToken, test }) {
  if (document.querySelector('.alarm')) return;
  const box = document.createElement('div');
  box.className = 'alarm'; box.setAttribute('role', 'alertdialog');
  let left = 30, done = false;
  let ctx = null; try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch {}
  box.innerHTML = `<h1>${test ? 'Prova allarme' : 'Sei caduto?'}</h1><div class="count" id="cnt">${left}</div><p>${test ? 'È solo una prova: allo zero non viene avvisato nessuno.' : (session ? 'Allo zero avviso il gruppo con la tua posizione.' : (notifyIds && notifyIds.length ? 'Allo zero avviso le persone che hai scelto, con la tua posizione.' : 'Non hai scelto nessuno da avvisare: allo zero non parte nessun avviso.'))}</p><button class="cancel" id="ok">STO BENE</button>`;
  document.body.appendChild(box);
  const tick = setInterval(async () => {
    left--; box.querySelector('#cnt').textContent = left;
    try { navigator.vibrate && navigator.vibrate([400, 100, 400]); } catch {}
    if (ctx) beep(ctx);
    if (left <= 0 && !done) { done = true; clearInterval(tick); send(); }
  }, 1000);
  box.querySelector('#ok').onclick = () => { done = true; clearInterval(tick); rec?.diag && rec.diag.event('alarm', 'cancel'); box.remove(); ctx && ctx.close(); toast('Allarme annullato'); };

  async function send() {
    ctx && ctx.close();
    rec?.diag && rec.diag.event('alarm', test ? 'test' : 'sent');
    if (test) { box.remove(); toast('Prova finita: nessun avviso inviato.'); return; }
    const p = rec?.pos || [null, null];
    // stesso id a ogni tentativo: dopo una caduta la rete può mancare, si riprova finché non parte
    const id = crypto.randomUUID();
    let retry = null;
    const attempt = async () => {
      box.innerHTML = '<h1>Invio avviso…</h1>';
      try {
        const { result } = await api.raiseAlert({ id, session_id: session?.id, lat: p[0], lon: p[1], notify_ids: notifyIds, follow_token: followToken });
        box.style.animation = 'none'; box.style.background = '#1a0505';
        box.innerHTML = `<h1>Avviso inviato</h1><p>${result && result.notified ? `Avvisate ${result.notified} persone.` : 'Nessuno da avvisare.'}</p><button class="cancel" id="fine">STO BENE</button><button class="btn" id="keep">Lascia l'avviso aperto</button>`;
        box.querySelector('#fine').onclick = async () => { await api.resolveAlert(id, true).catch(() => {}); box.remove(); toast('Ho avvisato che stai bene.'); };
        box.querySelector('#keep').onclick = () => box.remove();
      } catch (e) {
        box.innerHTML = `<h1>Avviso non inviato</h1><p>${esc(api.errText(e))}</p><p>Riprovo tra 15 secondi.</p><button class="cancel" id="x">STO BENE</button>`;
        retry = setTimeout(attempt, 15000);
        box.querySelector('#x').onclick = () => {
          clearTimeout(retry); box.remove(); toast('Avviso annullato');
          api.resolveAlert(id, false).catch(() => {});  // l'allarme può essere già stato inserito
        };
      }
    };
    attempt();
  }
}
