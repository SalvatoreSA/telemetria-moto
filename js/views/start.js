// «Inizia un giro»: Via subito, e una riga per ogni scelta col suo valore di adesso (percorso, moto,
// fantasma, voce, posizione live, caduta, sensori). Ogni riga apre un pannello; le scelte restano salvate.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, esc, go, toast, sheet, fmt1, fmtInt, fmtDate, I, isComputer, shape } from '../ui.js';
import { nav, topbar } from '../app.js';
import { loadCalibration, calibrate, requestMotion, motionNeedsPermission, vibLevel, MountProbe, probeStep, applyProbe } from '../recorder.js';
import { realRide } from '../coach.js';
import { decode } from '../track.js';
import { voiceSupported, prime, beep as limitBeep } from '../voice.js';
import { radioSupported, askMic } from '../radio.js';
import { getRoute, setRoute, clearRoute, rideLine } from '../route.js';
import { bikeIcon, kindName } from '../bikes.js';
import { startRide, GHOSTS } from './record.js';

const PREFS = 'piega_rec_prefs';
const prefs = () => { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } };
const savePrefs = p => localStorage.setItem(PREFS, JSON.stringify({ ...prefs(), ...p }));
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const day = iso => fmtDate(iso, false).toLowerCase();

export async function viewStart(app, { params: [sid] }) {
  const session = sid ? await api.getSession(sid) : null;
  if (sid && (!session || session.ended_at)) { toast('Questa uscita è chiusa.'); return go('#/'); }
  const title = session ? 'Uscita di gruppo' : 'Nuovo giro';
  // computer (puntatore preciso e nessun tocco): niente sensori di movimento né GPS vero, si registra dal telefono
  if (isComputer()) {
    app.innerHTML = `<div class="page">${topbar(title, '#/')}
      <div class="card stack"><h2>Si registra dal telefono</h2>
      <p style="margin:0">Piega misura piega, forze G e posizione con i sensori del telefono fissato al manubrio: un computer non li ha. Apri <b>${esc(location.host + location.pathname)}</b> sul telefono ed entra con lo stesso account.</p>
      <p class="small muted" style="margin:0">Da qui puoi guardare e confrontare i giri, cercare strade, gestire gruppi e condivisioni${session ? ' e seguire l\'uscita' : ''}.</p>
      <div class="row">${session ? `<a class="btn primary" href="#/uscita/${esc(session.id)}">Segui l'uscita</a>` : ''}<a class="btn" href="#/giri">I tuoi giri</a><a class="btn" href="#/esplora">Cerca una strada</a></div></div>
    </div>${nav('home')}`;
    return;
  }
  const p = prefs();
  const [friendsQ, past, bikes, route0] = await Promise.all([session ? [] : api.friends().catch(() => null), api.myRides().catch(() => []).then(l => l.filter(realRide)), api.garage().catch(() => null), getRoute()]);
  const friends = friendsQ || [];
  const lastBike = localStorage.getItem('piega_bike');
  const S = {
    cal: loadCalibration(), route: route0, bike: lastBike === 'none' ? null : bikes?.find(b => b.id === lastBike) || bikes?.[0] || null,
    ghost: p.ghost === 'off' || past.some(r => r.id === p.ghost) ? p.ghost : 'auto',
    voice: p.voice || 'off', limit: p.limit || 0, voiceGhost: !!p.voiceGhost, radio: !!(session ? p.radio : p.radioLink), shareLive: !!p.shareLive, crash: p.crash !== false, diag: p.diag !== false,
    // solo chi compare nell'elenco: niente persone di gruppi lasciati o scelte da un altro account
    // su questo telefono (senza rete l'elenco non si carica e si tengono le scelte salvate)
    notify: new Set(friendsQ ? (p.notify || []).filter(id => friends.some(f => f.id === id)) : (p.notify || [])),
  };
  const keep = () => savePrefs({ voice: S.voice, limit: S.limit, voiceGhost: S.voiceGhost, crash: S.crash, diag: S.diag, ghost: S.ghost, [session ? 'radio' : 'radioLink']: S.radio, ...(session ? {} : { shareLive: S.shareLive, notify: [...S.notify] }) });
  const geoOk = 'geolocation' in navigator, canTalk = radioSupported();
  // fantasma: si preparano sul telefono i giri più recenti (in moto la rete può mancare)
  if (past.length && S.ghost !== 'off') setTimeout(() => api.ghostTracks(S.ghost === 'auto' ? past.slice(0, GHOSTS) : past.filter(r => r.id === S.ghost)).catch(() => {}), 1200);

  app.innerHTML = `<div class="page start">${topbar(title, '#/')}
    ${session ? `<div class="card"><span class="pill live">In corso</span><h2 style="margin-top:6px">${esc(session.name)}</h2><p class="muted small" style="margin-bottom:0">${esc(session.groups?.name || '')} vede la tua posizione per tutta l'uscita e riceve il giro.</p></div>` : ''}
    ${!geoOk ? '<p class="banner">Questo browser non dà accesso al GPS.</p>' : ''}
    <p class="lead">Telefono fissato al manubrio, schermo verso di te. Piega si calibra da sola nei primi rettilinei.</p>
    <div class="setl" id="rows"></div>
    <div class="gobar"><button class="btn primary go" id="startBtn" ${geoOk ? '' : 'disabled'}>Via</button></div>
    <p class="small muted" style="text-align:center;margin:0">Per fermare la registrazione tieni premuto Stop.</p>
  </div>${nav('home')}`;

  // ---------------------------------------------------------------- le righe
  const VC = { off: 'Spenta', all: 'Ogni curva', best: 'Solo i nuovi massimi' };
  const names = () => friends.filter(f => S.notify.has(f.id)).map(f => f.display_name);
  const rows = () => {
    const n = names(), g = past.find(r => r.id === S.ghost), voice = [S.voice !== 'off' || !(S.limit || S.voiceGhost) ? VC[S.voice] : '', S.voiceGhost && past.length ? 'distacco' : '', S.limit ? `fischio a ${S.limit}°` : ''].filter(Boolean).join(', ');
    return [
      ['route', 'Percorso', S.route ? `<b>${esc(S.route.name)}</b>, ${fmt1(S.route.km)} km` : 'Libero'],
      ['bike', 'Moto', bikes?.length ? (S.bike ? `<b>${esc(S.bike.name)}</b>` : 'Nessuna di queste') : 'Aggiungi la tua'],
      ['ghost', 'Fantasma', !past.length ? 'Dal prossimo giro' : S.ghost === 'off' ? 'Nessuno' : g ? esc(g.title) : 'Il mio più veloce'],
      ['voice', 'Voce nel casco', voiceSupported() ? voice : 'Questo browser non parla'],
      session ? null : ['shareLive', 'Posizione live', S.shareLive, 'Il link lo mandi dal cruscotto'],
      canTalk && (session || S.shareLive) ? ['radio', session ? 'Parla coi compagni' : 'Parla con chi ti segue', S.radio, 'Serve il casco o gli auricolari col microfono'] : null,
      ['crash', 'Se cado', !S.crash ? 'Spento' : session ? 'Avvisa il gruppo' : n.length ? `Avvisa ${esc(n[0])}${n.length > 1 ? ` e ${n.length > 2 ? 'altri ' + (n.length - 1) : esc(n[1])}` : ''}` : S.notify.size ? `Avvisa ${S.notify.size} ${S.notify.size === 1 ? 'persona' : 'persone'}` : 'Suona, nessuno da avvisare'],
      ['sensors', 'Sensori', S.cal ? `Calibrati ${day(S.cal.at)}` : 'Si calibrano in marcia'],
      ['screen', 'Schermo', 'Resta acceso'],
    ].filter(Boolean);
  };
  const draw = () => {
    const box = $('#rows'); if (!box) return;
    box.innerHTML = rows().map(([k, n, v, note]) => (typeof v === 'boolean' ? `<label class="setr"><span class="n">${n}${note && v ? `<small>${note}</small>` : ''}</span><input type="checkbox" role="switch" class="sw" data-sw="${k}" ${v ? 'checked' : ''}></label>`
      : `<button class="setr" data-k="${k}"><span class="n">${n}</span><span class="v">${v}</span></button>`)).join('');
    box.querySelectorAll('[data-sw]').forEach(i => i.onchange = async () => {
      const k = i.dataset.sw; S[k] = i.checked; keep(); draw(); box.querySelector(`[data-sw="${k}"]`)?.focus();
      // il permesso per il microfono si chiede adesso, non a «Via» coi guanti già infilati
      if (k === 'radio' && S.radio) try { await askMic(); } catch (e) { S.radio = false; keep(); draw(); toast(e.message, 5000); }
    });
    box.querySelectorAll('[data-k]').forEach(b => b.onclick = () => PANEL[b.dataset.k]());
  };
  // elenco di scelte: la riga di adesso è segnata, un tocco sceglie e chiude
  const pick = (h, intro, items, onPick, foot = '') => sheet(`<h2>${h}</h2>${intro ? `<p class="small muted">${intro}</p>` : ''}<div class="list">${items.map((o, i) => `<button class="item pk ${o.on ? 'on' : ''}" data-i="${i}" ${o.on ? 'aria-current="true"' : ''}>${o.icon || ''}<div class="grow"><div class="t">${o.t}</div>${o.s ? `<div class="s">${o.s}</div>` : ''}</div></button>`).join('')}</div>${foot}`,
    (el, close) => { el.querySelectorAll('[data-i]').forEach(b => b.onclick = async () => { const o = items[+b.dataset.i]; if (await onPick(o, close, b) !== false) { close(); keep(); draw(); } }); });

  const PANEL = {
    route() {
      const items = [S.route && { t: 'Togli il percorso', s: esc(S.route.name), off: true, icon: `<span class="shp">${shape(S.route.line, { size: 44 })}</span>` }, { t: 'Cerca una strada bella', s: 'Attorno a dove sei, o un giro ad anello', go: '#/esplora' }, ...past.slice(0, 12).map(r => ({ t: esc(r.title), s: `Rifai il giro del ${day(r.started_at)}, ${fmtInt(r.distance_m / 1000)} km`, r }))].filter(Boolean);
      pick('Percorso', 'Sul cruscotto vedi la linea da seguire e quanto manca alla fine. Non dà indicazioni di svolta: per arrivare alla partenza usa il navigatore.', items, async (o, close, b) => {
        if (o.go) { close(); go(o.go); return false; }
        if (o.off) { await clearRoute(); S.route = null; return true; }
        b.disabled = true;
        try {
          const d = await api.getRide(o.r.id); if (!d?.track) throw new Error('Traccia non trovata.');
          await setRoute({ name: o.r.title, kind: 'ride', id: o.r.id, line: rideLine(decode(d.track)) }); S.route = await getRoute(); return true;
        } catch (e) { b.disabled = false; toast(api.errText(e)); return false; }
      });
    },
    bike() {
      if (!bikes?.length) return go('#/garage');
      pick('Con che moto', 'I chilometri del giro vanno al suo contachilometri. Nel replay 3D vedi lei.', [...bikes.map(b => ({ t: esc(b.name), s: `${kindName(b.kind)} · ${fmtInt(b.km)} km`, on: S.bike?.id === b.id, b, icon: `<span class="bk">${bikeIcon(b, { w: 72 })}</span>` })), { t: 'Nessuna di queste', on: !S.bike, icon: '<span class="bk"></span>' }],
        o => { S.bike = o.b || null; localStorage.setItem('piega_bike', o.b?.id || 'none'); return true; }, '<a class="btn block" href="#/garage" data-close style="margin-top:12px">Vai al garage</a>');
    },
    ghost() {
      if (!past.length) return toast('Dal prossimo giro, sulle strade già fatte vedrai il distacco da te stesso.', 4000);
      pick('Fantasma', 'Quando passi da una strada già fatta, il cruscotto mostra il distacco in secondi, la piega che avevi lì (punta viola sull\'arco) e com\'è andata ogni curva. Le soste non contano.',
        [{ t: 'Il più veloce dei miei giri', s: 'Su ogni strada quello giusto, da solo', v: 'auto' }, { t: 'Nessuno', v: 'off' }, ...past.slice(0, 20).map(r => ({ t: esc(r.title), s: `${fmtDate(r.started_at, false)}, ${fmtInt(r.distance_m / 1000)} km`, v: r.id }))].map(o => ({ ...o, on: S.ghost === o.v })), o => { S.ghost = o.v; return true; });
    },
    voice() {
      if (!voiceSupported()) return toast('Questo browser non sa parlare.');
      sheet(`<h2>Voce nel casco</h2><div class="stack" style="margin-top:12px">
        <label class="f">A fine curva dimmi piega e velocità<select id="vcSel">${[['off', 'Mai'], ['all', 'Ogni curva da 15° in su'], ['best', 'Solo quando faccio un nuovo massimo']].map(([v, t]) => `<option value="${v}" ${S.voice === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="f">Fischio se supero<select id="vlSel"><option value="0">Mai</option>${[20, 25, 30, 35, 40, 45, 50].map(v => `<option value="${v}" ${S.limit === v ? 'selected' : ''}>${v}° di piega</option>`).join('')}</select></label>
        ${past.length ? `<label class="check"><input type="checkbox" id="vgSel" ${S.voiceGhost ? 'checked' : ''}><span><b>Dimmi il distacco dal fantasma</b><span class="small muted">Dopo ogni curva fatta insieme: «Guadagni 3 decimi».</span></span></label>` : ''}
        <p class="small muted" style="margin:0">Parla solo a curva finita. Collega il casco o gli auricolari al telefono come per la musica e alza il volume.</p>
        <div class="row"><button class="btn grow" id="vTest">Prova la voce</button><button class="btn primary grow" data-close>Fatto</button></div></div>`, el => {
        const q = s => el.querySelector(s), read = () => { S.voice = q('#vcSel').value; S.limit = +q('#vlSel').value; S.voiceGhost = q('#vgSel') ? q('#vgSel').checked : S.voiceGhost; keep(); draw(); };
        el.querySelectorAll('select, input').forEach(i => i.onchange = read);
        q('#vTest').onclick = () => { prime('Destra 32, a 68 all\'ora' + (S.voiceGhost && past.length ? '. Guadagni 3 decimi' : '')); if (S.limit) setTimeout(limitBeep, 3500); };
      });
    },
    crash() {
      sheet(`<h2>Se cado</h2><div class="stack">
        <label class="check"><input type="checkbox" id="crash" ${S.crash ? 'checked' : ''}><span><b>Rilevamento caduta</b><span class="small muted">Se dopo un urto la moto resta a terra e ferma, il telefono suona e hai 30 secondi per annullare. Poi parte l'avviso ${session ? 'al gruppo' : 'alle persone scelte qui sotto'} con la tua posizione. Funziona col telefono fissato alla moto e da quando è calibrato. Non chiama i soccorsi.</span></span></label>
        ${session ? '' : `<div id="friendsBox"><b>Chi avvisare</b><p class="small muted" style="margin:4px 0 0">Ricevono una notifica col punto in cui sei e, se condividi la posizione live, il link per seguirti.</p>
          ${friends.length ? friends.map(f => `<label class="setr"><span class="n">${esc(f.display_name)} <span class="muted small">@${esc(f.username)}</span></span><input type="checkbox" class="sw" data-friend="${f.id}" ${S.notify.has(f.id) ? 'checked' : ''}></label>`).join('') : '<p class="small muted">Qui compaiono i membri dei tuoi gruppi: crea un gruppo o entra in uno per poter scegliere chi avvisare.</p>'}</div>`}
        <button class="btn primary" data-close>Fatto</button></div>`, el => {
        el.querySelector('#crash').onchange = e => { S.crash = e.target.checked; keep(); draw(); };
        el.querySelectorAll('[data-friend]').forEach(c => c.onchange = () => { c.checked ? S.notify.add(c.dataset.friend) : S.notify.delete(c.dataset.friend); keep(); draw(); });
      });
    },
    sensors: () => sensorSheet(S, () => { S.cal = loadCalibration(); keep(); draw(); }),
    screen: () => sheet(`<h2>Schermo</h2><p>Piega tiene lo schermo acceso da sola: se si spegne o cambi app, la registrazione si ferma. Collega il telefono alla presa USB della moto.</p>
      ${isIOS ? '<p>Su iPhone, per sicurezza, imposta anche <b>Impostazioni → Schermo e luminosità → Blocco automatico → Mai</b>. Col telefono in verticale attiva pure il blocco rotazione dal Centro di Controllo: il cruscotto resta fermo comunque, ma così iOS non prova nemmeno a girarlo in piega.</p>' : ''}<button class="btn primary block" data-close>Ho capito</button>`),
  };
  draw();

  $('#startBtn').onclick = async e => {
    e.target.disabled = true;
    const voiceOn = S.voice !== 'off' || S.limit || S.voiceGhost;
    // la voce si sblocca solo dentro un tocco: va fatto qui, prima di qualsiasi attesa
    if (voiceOn) prime();
    keep();
    const shareLive = !session && S.shareLive;
    // su iPhone il permesso per i sensori va chiesto con un tocco
    if (motionNeedsPermission()) await requestMotion();
    // in un'uscita avvisi e posizione vanno al gruppo, come dice la schermata
    startRide(app, { session, shareLive, crash: S.crash, diag: S.diag, ghost: past.length ? S.ghost : 'off', voice: { curves: S.voice, limit: S.limit, ghost: S.voiceGhost }, radio: canTalk && S.radio && (!!session || shareLive), route: S.route, notifyIds: session ? [] : [...S.notify] });
  };
}

// ------------------------------------------------------------------ sensori e calibrazione
function sensorSheet(S, onChange) {
  const cal = S.cal; let stopProbe = null, open = true;
  sheet(`<h2>Sensori</h2><div class="stack">
    <p class="small muted" style="margin:0">Non serve calibrare: Piega lo fa da sola in marcia. Farlo qui prende dieci secondi e dà piega, forze G e rilevamento caduta dal primo metro. Moto dritta e ferma, non sul cavalletto laterale, meglio a motore acceso.</p>
    <p class="small" id="calInfo" style="margin:0">${cal ? `Ultima calibrazione: ${new Date(cal.at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}. Rifalla se hai spostato il supporto.` : 'Non ancora calibrato.'}</p>
    <ol class="calsteps" id="calSteps">${calStepsHtml(calState(cal))}</ol>
    <div class="progress" id="calBar" hidden><i></i></div>
    <div class="probe stack" id="probe" hidden>
      <p style="margin:0" id="probeText"></p>
      <div class="progress" id="probeBar"><i></i></div>
      <p class="small" style="margin:0" id="probeRes" hidden></p>
      <div class="row" style="gap:8px"><button class="btn primary" id="probeNext" hidden>Avanti</button><button class="btn" id="probeRetry" hidden>Riprova</button><button class="btn" id="probeSkip">Salta</button></div>
    </div>
    <p class="small" style="margin:0" id="calKnown" ${cal ? '' : 'hidden'}>${cal ? knownText(cal) : ''}</p>
    <button class="btn primary" id="calBtn">${cal ? 'Ricalibra' : 'Calibra ora'}</button>
    <label class="check"><input type="checkbox" id="diag" ${S.diag ? 'checked' : ''}><span><b>Registrazione diagnostica</b><span class="small muted">Salva anche i dati grezzi di sensori e GPS (circa 6 MB all'ora, sul telefono; si tengono le ultime 6). Con quelli un giro si può ricalcolare quando la misura migliora.</span></span></label>
    <button class="btn" data-close>Chiudi</button></div>`, el => {
    const q = s => el.querySelector(s), calBtn = q('#calBtn'), bar = q('#calBar');
    q('#diag').onchange = e => { S.diag = e.target.checked; onChange(); };
    // stato dei tre passi, mostrato passo per passo: cosa è stato rilevato e cosa no
    const steps = calState(null), paint = () => { q('#calSteps').innerHTML = calStepsHtml(steps); };
    calBtn.onclick = async () => {
      const perm = await requestMotion();
      if (perm !== 'granted') { toast(perm === 'unsupported' ? 'Questo dispositivo non ha sensori di movimento.' : 'Permesso per i sensori di movimento negato.'); return; }
      calBtn.disabled = true; bar.hidden = false; calBtn.textContent = 'Non muovere la moto…';
      Object.assign(steps, calState(null), { cal: { run: true } }); paint(); q('#calKnown').hidden = true;
      try {
        const c = await calibrate(3000, f => { bar.firstElementChild.style.width = (f * 100) + '%'; });
        onChange();
        q('#calInfo').textContent = 'Calibrato adesso. Sul cruscotto la piega si vede anche da fermi (col manubrio dritto è l\'inclinazione vera della moto); nei massimi e nel giro salvato conta solo da 10 km/h, perché girando il manubrio il telefono si inclina.';
        steps.cal = { ok: true, vib: c.vib }; paint();
        calBtn.textContent = 'Ricalibra'; bar.hidden = true;
        if (open) await probeSteps(c);
      } catch (e) { steps.cal = { ok: false, why: e.message }; paint(); toast(e.message); calBtn.textContent = 'Riprova la calibrazione'; }
      calBtn.disabled = false; bar.hidden = true; onChange();
    };
    // Due passi facoltativi dopo la calibrazione: così destra e sinistra sono giuste dal primo metro,
    // invece di impararle nelle prime curve. Ogni passo mostra cosa ha rilevato e aspetta «Avanti»:
    // prima partivano uno dopo l'altro e non si capiva quale fosse andato e quale no.
    async function probeSteps(c) {
      const box = q('#probe'), text = q('#probeText'), pbar = q('#probeBar').firstElementChild, res = q('#probeRes');
      const next = q('#probeNext'), retry = q('#probeRetry'), skip = q('#probeSkip');
      const probe = new MountProbe(c);
      let skipped = false, aborted = false, wake = null;
      const press = k => () => { const w = wake; wake = null; w?.(k); };
      skip.onclick = () => { skipped = true; probe.skip?.(); press('skip')(); };
      next.onclick = press('next'); retry.onclick = press('retry');
      // chiudere il pannello salta tutti i passi rimasti, «Salta» solo quello in corso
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
      box.hidden = false; box.scrollIntoView({ block: 'center' });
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
        const k = q('#calKnown'); k.innerHTML = knownText(c); k.hidden = false;
      }
    }
  }, { onClose: () => { open = false; stopProbe?.(); } });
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
