// «Inizia un giro»: Via subito, e una riga per ogni scelta col suo valore di adesso (percorso, moto,
// fantasma, voce, posizione live, caduta, sensori). Ogni riga apre un pannello; le scelte restano salvate.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, esc, go, toast, sheet, pickSheet, fmt1, fmtInt, fmtDate, I, isComputer, shape, setRow, addFromShare, fmtUp, fmtDay } from '../ui.js';
import { nav, topbar } from '../app.js';
import { loadCalibration, calibrate, requestMotion, motionNeedsPermission, vibLevel, MountProbe, probeStep, applyProbe } from '../recorder.js';
import { realRide } from '../coach.js';
import { decode } from '../track.js';
import { voiceSupported, prime, beep as limitBeep, gainText, curveText } from '../voice.js';
import { radioSupported, askMic } from '../radio.js';
import { getRoute, setRoute, clearRoute, rideLine } from '../route.js';
import { bikeIcon, kindName } from '../bikes.js';
import { startRide, GHOSTS } from './record.js';
import { keepAwake, readyAwake } from '../awake.js';
import { $t, LOCALE } from '../i18n.js';

const PREFS = 'piega_rec_prefs';
const prefs = () => { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } };
const savePrefs = p => localStorage.setItem(PREFS, JSON.stringify({ ...prefs(), ...p }));
const day = fmtDay;

export async function viewStart(app, { params: [sid] }) {
  const session = sid ? await api.getSession(sid) : null;
  if (sid && (!session || session.ended_at)) { toast($t('Questa uscita è chiusa.')); return go('#/', { replace: true }); }
  const title = session ? session.name : $t('Nuovo giro'), back = session ? '#/gruppo/' + session.group_id : '#/';
  // computer (puntatore preciso e nessun tocco): niente sensori di movimento né GPS vero, si registra dal telefono
  if (isComputer()) {
    app.innerHTML = `<div class="page narrow">${topbar(title, back)}
      <h2>${$t('Si registra dal telefono')}</h2>
      <p>${$t`Piega, forze G e posizione si misurano coi sensori del telefono fissato al manubrio: un computer non li ha. Apri <b>${esc(location.host + location.pathname)}</b> sul telefono ed entra con lo stesso account.`}</p>
      <p class="muted">${$t('Da qui guardi e confronti i giri, cerchi strade, gestisci gruppi e condivisioni.')}</p>
      <div class="row">${session ? `<a class="btn primary" href="#/uscita/${esc(session.id)}">${$t`Segui l'uscita`}</a>` : ''}<a class="btn" href="#/giri">${$t('I tuoi giri')}</a><a class="btn" href="#/esplora">${$t('Cerca una strada')}</a></div>
    </div>${nav('home')}`;
    return;
  }
  const p = prefs(), told = !p.who || p.who === me.id ? p.notify || [] : [];     // chi avvisare: non le scelte di un altro account
  const [friendsQ, past, bikes, route0] = await Promise.all([session ? [] : api.soon(api.friends(), null), api.soon(api.myRides(), []).then(l => l.filter(realRide)), api.soon(api.garage(), null), getRoute()]);
  const friends = friendsQ || [];
  const lastBike = localStorage.getItem('piega_bike');
  const S = {
    cal: loadCalibration(), route: route0, bike: lastBike === 'none' ? null : bikes?.find(b => b.id === lastBike) || bikes?.[0] || null,
    ghost: p.ghost === 'off' || past.some(r => r.id === p.ghost) ? p.ghost : 'auto',
    voice: p.voice || 'off', limit: p.limit || 0, voiceGhost: !!p.voiceGhost, radio: !!(session ? p.radio : p.radioLink), shareLive: !!p.shareLive, crash: p.crash !== false, diag: p.diag !== false,
    // solo chi compare nell'elenco: niente persone di gruppi lasciati (senza rete l'elenco non si carica e si
    // tengono le scelte salvate)
    notify: new Set(friendsQ ? told.filter(id => friends.some(f => f.id === id)) : told),
  };
  const keep = () => savePrefs({ voice: S.voice, limit: S.limit, voiceGhost: S.voiceGhost, crash: S.crash, diag: S.diag, ghost: S.ghost, [session ? 'radio' : 'radioLink']: S.radio, ...(session ? {} : { shareLive: S.shareLive, notify: [...S.notify], who: me.id }) });
  const geoOk = 'geolocation' in navigator, canTalk = radioSupported();
  // fantasma: si preparano sul telefono i giri più recenti (in moto la rete può mancare)
  if (past.length && S.ghost !== 'off') setTimeout(() => api.ghostTracks(S.ghost === 'auto' ? past.slice(0, GHOSTS) : past.filter(r => r.id === S.ghost)).catch(() => {}), 1200);

  app.innerHTML = `<div class="page start">${topbar(title, back)}
    ${!geoOk ? `<p class="banner">${$t('Questo browser non dà accesso al GPS.')}</p>` : ''}
    <p class="lead">${session ? $t`<b>${esc(session.groups?.name || $t('Il gruppo'))}</b> vede la tua posizione per tutta l'uscita e riceve il giro.` + ' ' : ''}${$t('Telefono fissato al manubrio, schermo verso di te. Piega si calibra da sola nei primi rettilinei.')}</p>
    <div class="setl" id="rows"></div>
    <p class="note">${$t('Lo schermo resta acceso da solo: collega il telefono alla presa USB della moto.')}${addFromShare ? ` <button class="lnk" id="tips">${$t('Altri due consigli')}</button>` : ''}</p>
    <div class="gobar"><button class="btn primary go" id="startBtn" ${geoOk ? '' : 'disabled'}><span>${$t('Via')}</span>${I.go}</button></div>
  </div>${nav('home')}`;

  readyAwake();

  // ---------------------------------------------------------------- le righe
  const VC = { off: $t('Spenta'), all: $t('Ogni curva'), best: $t('Solo i nuovi massimi') };
  const names = () => friends.filter(f => S.notify.has(f.id)).map(f => f.display_name);
  const rows = () => {
    const n = names(), g = past.find(r => r.id === S.ghost), voice = [S.voice !== 'off' || !(S.limit || S.voiceGhost) ? VC[S.voice] : '', S.voiceGhost && past.length ? $t('distacco') : '', S.limit ? $t`fischio a ${S.limit}°` : ''].filter(Boolean).join(', ');
    return [
      ['route', $t('Percorso'), S.route ? `<b>${esc(S.route.name)}</b>, ${fmt1(S.route.km)} km` : $t('Libero')],
      ['bike', $t('Moto'), bikes?.length ? (S.bike ? `<b>${esc(S.bike.name)}</b>` : $t('Nessuna di queste')) : $t('Aggiungi la tua')],
      ['ghost', $t('Fantasma'), !past.length ? $t('Dal prossimo giro') : S.ghost === 'off' ? $t('Nessuno') : g ? esc(g.title) : $t('Il mio più veloce')],
      ['voice', $t('Voce nel casco'), voiceSupported() ? voice : $t('Questo browser non parla')],
      session ? null : ['shareLive', $t('Posizione live'), S.shareLive, $t('Il link lo mandi dal cruscotto')],
      canTalk && (session || S.shareLive) ? ['radio', session ? $t('Parla coi compagni') : $t('Parla con chi ti segue'), S.radio, $t('Serve il casco o gli auricolari col microfono')] : null,
      ['crash', $t('Se cado'), !S.crash ? $t('Spento') : session ? $t('Avvisa il gruppo') : n.length ? (n.length > 2 ? $t`Avvisa ${esc(n[0])} e altri ${n.length - 1}` : n.length > 1 ? $t`Avvisa ${esc(n[0])} e ${esc(n[1])}` : $t`Avvisa ${esc(n[0])}`) : S.notify.size ? (S.notify.size === 1 ? $t('Avvisa una persona') : $t`Avvisa ${S.notify.size} persone`) : $t('Suona, nessuno da avvisare')],
      ['sensors', $t('Sensori'), S.cal ? $t`Calibrati ${day(S.cal.at)}` : $t('Si calibrano in marcia')],
    ].filter(Boolean);
  };
  const draw = () => {
    const box = $('#rows'); if (!box) return;
    box.innerHTML = rows().map(([k, n, v, note]) => setRow(k, n, v, { note: v === true ? note : '' })).join('');
    box.querySelectorAll('[data-sw]').forEach(i => i.onchange = async () => {
      const k = i.dataset.sw; S[k] = i.checked; keep(); draw(); box.querySelector(`[data-sw="${k}"]`)?.focus();
      // il permesso per il microfono si chiede adesso, non a «Via» coi guanti già infilati
      if (k === 'radio' && S.radio) try { await askMic(); } catch (e) { S.radio = false; keep(); draw(); toast(e.message, 5000); }
    });
    box.querySelectorAll('[data-k]').forEach(b => b.onclick = () => PANEL[b.dataset.k]());
  };
  const pick = (h, intro, items, onPick, foot) => pickSheet(h, intro, items, async (o, close, b) => { if (await onPick(o, close, b) !== false) { close(); keep(); draw(); } }, foot);

  const PANEL = {
    route() {
      const items = [S.route && { t: $t('Togli il percorso'), s: esc(S.route.name), off: true, icon: `<span class="shp">${shape(S.route.line, { size: 44 })}</span>` }, { t: $t('Cerca una strada bella'), s: $t('Attorno a dove sei, o un giro ad anello'), go: '#/esplora' }, ...past.slice(0, 12).map(r => ({ t: esc(r.title), s: $t`Rifai il giro del ${day(r.started_at)}, ${fmtInt(r.distance_m / 1000)} km`, r }))].filter(Boolean);
      pick($t('Percorso'), $t('Sul cruscotto vedi la linea da seguire e quanto manca alla fine. Non dà indicazioni di svolta: per arrivare alla partenza usa il navigatore.'), items, async (o, close, b) => {
        if (o.go) { close(); go(o.go); return false; }
        if (o.off) { await clearRoute(); S.route = null; return true; }
        b.disabled = true;
        try {
          const d = await api.getRide(o.r.id); if (!d?.track) throw new Error($t('Traccia non trovata.'));
          await setRoute({ name: o.r.title, kind: 'ride', id: o.r.id, line: rideLine(decode(d.track)) }); S.route = await getRoute(); return true;
        } catch (e) { b.disabled = false; toast(api.errText(e)); return false; }
      });
    },
    bike() {
      if (!bikes?.length) return go('#/garage');
      pick($t('Con che moto'), $t('I chilometri del giro vanno al suo contachilometri. Nel replay 3D vedi lei.'), [...bikes.map(b => ({ t: esc(b.name), s: `${kindName(b.kind)} · ${fmtInt(b.km)} km`, on: S.bike?.id === b.id, b, icon: `<span class="bk">${bikeIcon(b, { w: 72 })}</span>` })), { t: $t('Nessuna di queste'), on: !S.bike, icon: '<span class="bk"></span>' }],
        o => { S.bike = o.b || null; localStorage.setItem('piega_bike', o.b?.id || 'none'); return true; }, `<a class="btn block" href="#/garage">${$t('Vai al garage')}</a>`);
    },
    ghost() {
      if (!past.length) return sheet(`<h2>${$t('Fantasma')}</h2><p>${$t('Quando ripassi da una strada già fatta, il cruscotto mostra quanto guadagni o perdi su quel giro, e la piega che avevi lì.')}</p><p class="muted">${$t('Serve un giro salvato: comincia dal prossimo.')}</p>`);
      pick($t('Fantasma'), $t('Quando passi da una strada già fatta, il cruscotto mostra il distacco in secondi, la piega che avevi lì (punta viola sull\'arco) e com\'è andata ogni curva. Le soste non contano.'),
        [{ t: $t('Il più veloce dei miei giri'), s: $t('Su ogni strada quello giusto, da solo'), v: 'auto' }, { t: $t('Nessuno'), v: 'off' }, ...past.slice(0, 20).map(r => ({ t: esc(r.title), s: `${fmtDate(r.started_at, false)}, ${fmtInt(r.distance_m / 1000)} km`, v: r.id }))].map(o => ({ ...o, on: S.ghost === o.v })), o => { S.ghost = o.v; return true; });
    },
    voice() {
      if (!voiceSupported()) return toast($t('Questo browser non sa parlare.'));
      sheet(`<h2>${$t('Voce nel casco')}</h2><div class="stack">
        <label class="f">${$t('A fine curva dimmi piega e velocità')}<select id="vcSel">${[['off', $t('Mai')], ['all', $t('Ogni curva da 15° in su')], ['best', $t('Solo quando faccio un nuovo massimo')]].map(([v, t]) => `<option value="${v}" ${S.voice === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="f">${$t('Fischio se supero')}<select id="vlSel"><option value="0">${$t('Mai')}</option>${[20, 25, 30, 35, 40, 45, 50].map(v => `<option value="${v}" ${S.limit === v ? 'selected' : ''}>${$t`${v}° di piega`}</option>`).join('')}</select></label>
        ${past.length ? `<label class="check"><input type="checkbox" id="vgSel" ${S.voiceGhost ? 'checked' : ''}><span><b>${$t('Dimmi il distacco dal fantasma')}</b><span class="small muted">${$t('Dopo ogni curva fatta insieme: «Guadagni 3 decimi».')}</span></span></label>` : ''}
        <p class="small muted">${$t('Parla solo a curva finita. Collega il casco o gli auricolari al telefono come per la musica e alza il volume.')}</p>
        <button class="btn" id="vTest">${$t('Prova la voce')}</button></div>`, el => {
        const q = s => el.querySelector(s), read = () => { S.voice = q('#vcSel').value; S.limit = +q('#vlSel').value; S.voiceGhost = q('#vgSel') ? q('#vgSel').checked : S.voiceGhost; keep(); draw(); };
        el.querySelectorAll('select, input').forEach(i => i.onchange = read);
        q('#vTest').onclick = () => { prime(curveText(1, 32, 68) + (S.voiceGhost && past.length ? '. ' + gainText(0.3) : '')); if (S.limit) setTimeout(limitBeep, 3500); };
      });
    },
    crash() {
      sheet(`<h2>${$t('Se cado')}</h2>
        <label class="check"><input type="checkbox" id="crash" ${S.crash ? 'checked' : ''}><span><b>${$t('Rilevamento caduta')}</b><span class="small muted">${$t('Se dopo un urto la moto resta a terra e ferma, il telefono suona e hai 30 secondi per annullare.')} ${session ? $t('Poi parte l\'avviso al gruppo con la tua posizione.') : $t('Poi parte l\'avviso alle persone scelte qui sotto con la tua posizione.')} ${$t('Funziona col telefono fissato alla moto e da quando è calibrato. Non chiama i soccorsi.')}</span></span></label>
        ${session ? '' : `<div id="friendsBox"><h3>${$t('Chi avvisare')}</h3><p class="small muted">${$t('Ricevono un avviso col punto in cui sei e, se condividi la posizione live, il link per seguirti.')}</p>
          ${friends.length ? friends.map(f => `<label class="setr"><span class="n">${esc(f.display_name)} <span class="muted small">@${esc(f.username)}</span></span><input type="checkbox" class="sw" data-friend="${f.id}" ${S.notify.has(f.id) ? 'checked' : ''}></label>`).join('') : `<p class="small">${$t('Qui compaiono i membri dei tuoi gruppi: crea un gruppo o entra in uno per poter scegliere chi avvisare. <a href="#/gruppi">Vai ai gruppi</a>')}</p>`}</div>`}`, el => {
        el.querySelector('#crash').onchange = e => { S.crash = e.target.checked; keep(); draw(); };
        el.querySelectorAll('[data-friend]').forEach(c => c.onchange = () => { c.checked ? S.notify.add(c.dataset.friend) : S.notify.delete(c.dataset.friend); keep(); draw(); });
      });
    },
    sensors: () => sensorSheet(S, () => { S.cal = loadCalibration(); keep(); draw(); }),
  };
  draw();
  if ($('#tips')) $('#tips').onclick = () => sheet(`<h2>${$t('Schermo e rotazione')}</h2><p>${$t('Piega tiene lo schermo acceso da sola, ma se si spegne o cambi app la registrazione si ferma. Per sicurezza imposta anche <b>Impostazioni → Schermo e luminosità → Blocco automatico → Mai</b>.')}</p>
      <p>${$t('Col telefono in verticale attiva il blocco rotazione dal Centro di Controllo: il cruscotto resta fermo comunque, ma così il telefono non prova nemmeno a girarlo in piega.')}</p>`);

  $('#startBtn').onclick = async e => {
    // schermo acceso e voce si sbloccano solo dentro un tocco: vanno chiesti qui, prima di qualsiasi attesa
    keepAwake();
    e.currentTarget.disabled = true;
    const voiceOn = S.voice !== 'off' || S.limit || S.voiceGhost;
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
  sheet(`<h2>${$t('Sensori')}</h2><div class="stack">
    <p class="muted">${$t('Non serve calibrare: Piega lo fa da sola in marcia. Farlo qui prende dieci secondi e dà piega, forze G e rilevamento caduta dal primo metro. Moto dritta e ferma, non sul cavalletto laterale, meglio a motore acceso.')}</p>
    <p class="small" id="calInfo">${cal ? $t`Ultima calibrazione: ${new Date(cal.at).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })}. Rifalla se hai spostato il supporto.` : $t('Non ancora calibrato.')}</p>
    <ol class="calsteps" id="calSteps">${calStepsHtml(calState(cal))}</ol>
    <div class="progress" id="calBar" hidden><i></i></div>
    <div class="probe stack" id="probe" hidden>
      <p id="probeText"></p>
      <div class="progress" id="probeBar"><i></i></div>
      <p class="small" id="probeRes" hidden></p>
      <div class="row"><button class="btn primary" id="probeNext" hidden>${$t('Avanti')}</button><button class="btn" id="probeRetry" hidden>${$t('Riprova')}</button><button class="btn" id="probeSkip">${$t('Salta')}</button></div>
    </div>
    <p class="small" id="calKnown" ${cal ? '' : 'hidden'}>${cal ? knownText(cal) : ''}</p>
    <button class="btn primary" id="calBtn">${cal ? $t('Ricalibra') : $t('Calibra ora')}</button>
    <label class="check"><input type="checkbox" id="diag" ${S.diag ? 'checked' : ''}><span><b>${$t('Registrazione diagnostica')}</b><span class="small muted">${$t`Salva anche i dati grezzi di sensori e GPS (circa 6 MB all'ora, sul telefono; si tengono le ultime 6). Con quelli un giro si può ricalcolare quando la misura migliora.`}</span></span></label></div>`, el => {
    const q = s => el.querySelector(s), calBtn = q('#calBtn'), bar = q('#calBar');
    q('#diag').onchange = e => { S.diag = e.target.checked; onChange(); };
    // stato dei tre passi, mostrato passo per passo: cosa è stato rilevato e cosa no
    const steps = calState(null), paint = () => { q('#calSteps').innerHTML = calStepsHtml(steps); };
    calBtn.onclick = async () => {
      const perm = await requestMotion();
      if (perm !== 'granted') { toast(perm === 'unsupported' ? $t('Questo dispositivo non ha sensori di movimento.') : $t('Permesso per i sensori di movimento negato.')); return; }
      calBtn.disabled = true; bar.hidden = false; calBtn.textContent = $t('Non muovere la moto…');
      Object.assign(steps, calState(null), { cal: { run: true } }); paint(); q('#calKnown').hidden = true;
      try {
        const c = await calibrate(3000, f => { bar.firstElementChild.style.width = (f * 100) + '%'; });
        onChange();
        q('#calInfo').textContent = $t('Calibrato adesso. Sul cruscotto la piega si vede anche da fermi (col manubrio dritto è l\'inclinazione vera della moto); nei massimi e nel giro salvato conta solo da 10 km/h, perché girando il manubrio il telefono si inclina.');
        steps.cal = { ok: true, vib: c.vib }; paint();
        calBtn.textContent = $t('Ricalibra'); bar.hidden = true;
        if (open) await probeSteps(c);
      } catch (e) { steps.cal = { ok: false, why: e.message }; paint(); toast(e.message); calBtn.textContent = $t('Riprova la calibrazione'); }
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
          next.hidden = !good; retry.hidden = false; retry.textContent = good ? $t('Rifai') : $t('Riprova');
          const k = await new Promise(w => { wake = w; });
          if (k === 'skip' || skipped) { if (!good) { steps[key] = { skipped: true, tried: r }; paint(); } return good ? r : null; }
          if (k === 'next') return r;
        }
      };
      box.hidden = false; box.scrollIntoView({ block: 'center' });
      let msg = $t('Calibrazione fatta');
      try {
        const t = await step('tilt', `${$t('<b>Passo 2 di 3 · Inclina la moto verso destra</b> di qualche grado, col <b>manubrio dritto</b> (basta spostare il peso sul piede destro), <b>tienila ferma un attimo</b>, poi torna dritto.')}`,
          r => r.ok, 12000);
        skipped = false;
        if (!aborted) await step('bars', `${$t('<b>Passo 3 di 3 · Gira il manubrio tutto a destra, poi tutto a sinistra, poi dritto.</b> Se il telefono non è sul manubrio non cambia niente: va bene lo stesso.')}`,
          () => true, 12000);
        // anche senza l'inclinazione il passo del manubrio dice se il telefono è sullo sterzo
        const sg = applyProbe(c, probe, !t);
        if (sg) msg = sg.yaw ? $t('Fatto: destra e sinistra già riconosciute') : $t('Fatto: piega già orientata, il resto si impara nei primi metri');
      } finally {
        box.hidden = true; stopProbe = null; toast(msg);
        const k = q('#calKnown'); k.innerHTML = knownText(c); k.hidden = false;
      }
    }
  }, { onClose: () => { open = false; stopProbe?.(); } });
}

function vibText(v) {
  const l = vibLevel(v);
  return l === 'low' ? `${$t('<span style="color:var(--ok)">●</span> Vibrazioni del supporto: basse.')}`
    : l === 'mid' ? `${$t('<span style="color:var(--warn)">●</span> Vibrazioni del supporto: medie. Vanno bene; un supporto con smorzatore migliora la precisione della piega.')}`
    : `${$t('<span style="color:var(--bad)">●</span> Vibrazioni del supporto: alte. La piega sarà meno precisa e le vibrazioni forti possono danneggiare la fotocamera del telefono: meglio un supporto rigido con smorzatore.')}`;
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
  const one = (x, fmt, isOk) => !x ? [ICON.todo, ''] : x.run ? [ICON.run, $t('In corso…')] : x.skipped ? [ICON.skip, x.tried ? $t`Saltato. ${fmt(x.tried)}` : $t('Saltato: si impara in marcia.')] : [isOk(x) ? ICON.ok : ICON.no, fmt(x)];
  const c = s.cal;
  const cRow = !c ? [ICON.todo, ''] : c.run ? [ICON.run, $t('In corso…')] : c.ok ? [ICON.ok, c.vib != null ? vibText(c.vib) : $t('Fatto.')] : [ICON.no, esc(c.why || $t('Non riuscita.'))];
  return row(1, $t('Moto dritta e ferma'), ...cRow)
    + row(2, $t('Inclina a destra'), ...one(s.tilt, tiltText, x => x.ok))
    + row(3, $t('Gira il manubrio'), ...one(s.bars, barsText, x => x.moved));
}
const f1 = v => fmtUp(v, 1);
function tiltText(r) {
  if (r.ok) return $t`Rilevato: moto inclinata di ${f1(r.deg)}° a destra (il giroscopio ha visto ${f1(Math.abs(r.rollDeg))}°). La piega sa già qual è la destra.`;
  if (r.why === 'left') return $t('Non va: la moto si è inclinata a sinistra. Va inclinata a destra.');
  if (r.why === 'unclear') return $t`Non chiaro: il giroscopio ha visto ${f1(Math.abs(r.rollDeg ?? 0))}° contro ${f1(r.peak ?? 0)}° dell'inclinazione. Forse la moto si è mossa: riprova con calma.`;
  return $t('Non rilevato: nessuna inclinazione tenuta ferma (serve almeno 3°, tenuta un attimo).');
}
function barsText(b) {
  if (!b.moved) return $t('Nessuna rotazione vista: il telefono non è sullo sterzo, oppure il manubrio non si è girato. Va bene lo stesso.');
  if (b.steer) return $t`Rilevato: telefono sullo sterzo (gira attorno a un asse inclinato di ${f1(Math.abs(b.axis))}°, come l'asse di sterzo). Nelle curve lente l'app toglie l'inclinazione dovuta al manubrio girato.`;
  return $t`Rotazione vista attorno a un asse quasi verticale (${f1(Math.abs(b.axis))}°): il telefono non sembra sullo sterzo.`;
}
// cosa sa l'app dopo la calibrazione (versi e sterzo), in parole
function knownText(cal) {
  const s = cal.signs || {}, yes = `<span style="color:var(--ok)">${$t('sì')}</span>`, later = `<span style="color:var(--warn)">${$t('si impara in marcia')}</span>`;
  return `${$t`Destra e sinistra della piega: ${s.roll ? yes : later} · Verso di sterzata e frenate: ${s.yaw && s.long ? yes : later} · Telefono sullo sterzo:`} ${cal.steer == null ? $t('si scopre alle prime soste') : cal.steer ? $t('sì') : $t('no')}`;
}
