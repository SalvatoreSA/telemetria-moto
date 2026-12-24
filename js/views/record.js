// Registrazione: cruscotto di guida, allarme caduta, salvataggio. La preparazione è in start.js.
import * as api from '../api.js';
import { me } from '../api.js';
import { esc, go, toast, sheet, confirmBox, share, fmt1, fmtInt, curvesText, fmtDur, fmtKm, staleText, STALE_S, I, addFromShare, fmtTime } from '../ui.js';
import { Recorder, finishStored, loadCalibration, loadGyroOrder } from '../recorder.js';
import { cockpitHTML, cockpitUI, roadMap } from '../cockpit.js';
import { Ghost, ghostRef } from '../ghost.js';
import { realRide } from '../coach.js';
import { idb } from '../idb.js';
import { cumulative, decode, dist, bearing, trimStill, stats } from '../track.js';
import { Narrator, prime, speak, beep as limitBeep, hush } from '../voice.js';
import { Radio, radioSupported, radioButton, voiceItem } from '../radio.js';
import { RouteFollower, getRoute, clearRoute } from '../route.js';
import { RIDER_COLORS } from '../map.js';
import { startDiag, linkDiag } from '../diag.js';
import { awake, keepAwake, releaseAwake, readyAwake } from '../awake.js';
import { goBack } from '../app.js';
import { $t, LOCALE } from '../i18n.js';

// --------------------------------------------------------------- cruscotto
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

// Il riquadro degli avvisi sul cruscotto è uno solo. k dice di chi è: quello dello schermo che può spegnersi si toglie da sé, gli altri
// li toglie chi li ha letti.
function dashNote(dash, html, { k = '', bad = false } = {}) {
  const nb = dash.querySelector('#dnote'); if (!nb) return null;
  nb.classList.toggle('ok', !bad); nb.dataset.k = k; nb.innerHTML = html; nb.hidden = false;
  return nb;
}
// La voce di cronologia messa alla partenza (dash: 1) resta anche se la pagina si ricarica a metà giro. Finito il giro, o lasciato
// perdere, si torna a quella sotto; si aspetta di esserci, perché salvare cambia pagina.
const offDash = () => history.state?.dash && new Promise(r => { window.addEventListener('popstate', r, { once: true }); setTimeout(r, 800); history.back(); });

// Notifica di allarme arrivata mentre si guida (per esempio da chi ti ha scelto tra le persone
// da avvisare): si mostra sul cruscotto, che copre il resto dell'app.
export async function dashNotice(n) {
  const dash = document.querySelector('.dash:not(.follow)'), box = dash && dash.querySelector('#dnote');
  if (!box) return false;
  // allarme di un compagno dell'uscita: lo mostra già la vista del gruppo (una volta sola)
  const id = (n.url || '').split('/').pop();
  if (dash._grp && await dash._grp.hasAlert(id)) return true;
  const bad = /caduta/i.test(n.title || '');
  dashNote(dash, `<b>${esc(n.title || $t('Avviso'))}</b><span>${esc(n.body || '')}</span><span class="row"><button class="btn sm" id="dnOk">${$t('Ho visto')}</button></span>`, { bad });
  box.querySelector('#dnOk').onclick = () => { box.hidden = true; };
  if (bad) { try { navigator.vibrate && navigator.vibrate([600, 200, 600, 200, 600]); } catch {} }
  return true;
}

export async function startRide(app, { session, shareLive, crash, diag, notifyIds, resume, ghost = 'off', voice = null, radio = false, route = null, followToken: prevToken }) {
  // ripresa dopo un'interruzione: stesso link, così chi ti segue non lo perde
  const followToken = shareLive ? prevToken || crypto.randomUUID() : null;
  const canTalk = (session || followToken) && radioSupported();
  let talk = null;                                     // voce coi compagni o con chi segue il link
  const dash = document.createElement('div');
  const ghosts = ghost === 'off' ? null : ghostRider(ghost);
  dash.className = 'dash' + (session ? ' has-grp' : '') + (ghosts ? ' has-gh' : '');
  dash.innerHTML = cockpitHTML({
    mode: session ? $t('Gruppo') : $t('Solo'), ghost: !!ghosts,
    bar: `<span><i class="dot" id="gpsDot"></i><span id="gpsTxt">${$t('Cerco GPS…')}</span></span><span class="num" id="clock">0:00</span><span id="liveTxt"><span class="pill" id="gpsOnly" hidden>${$t('Solo GPS')}</span> ${session || followToken ? `<span class="pill live">${$t('Live')}</span>` : ''}</span>`,
    acts: `${followToken ? `<button class="btn sm" id="shareLink">${I.share}<span>${$t('Link')}</span></button>` : ''}${canTalk ? '<button class="btn sm" id="talk"></button>' : ''}<button class="hold" id="stop"><i></i><span>${canTalk || followToken ? $t('Tieni per fermare') : $t('Tieni premuto per fermare')}</span></button>`,
  });
  document.body.appendChild(dash);
  const releaseOrient = holdOrientation(dash);
  // chiesto già nel tocco che ha fatto partire il giro (awake.js); da qui si segue come va
  let diagLog = null;
  keepAwake({ moving: () => last?.s > 15, change: (yes, how) => diagLog?.event('schermo', [yes, how]) });
  // «Indietro» mentre si registra (basta un gesto col guanto) non porta via niente: si torna alla voce messa qui
  if (!history.state?.dash) history.pushState({ ...history.state, dash: 1 }, '', location.href);
  const onPop = () => { if (!history.state || history.state.dash) return; history.forward(); toast($t('Il giro continua. Per fermarlo tieni premuto il pulsante in basso.'), 4000); };
  window.addEventListener('popstate', onPop);
  // Interruzioni: con lo schermo spento o l'app in secondo piano il telefono ferma tutto (GPS,
  // sensori, rilevamento caduta, posizione live). Al ritorno lo si dice al pilota.
  let beat = Date.now(), hiddenAt = null;
  const onVis = () => {
    rec.diag && rec.diag.event('vis', document.visibilityState);
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 10000 && rec.running) interrupted(Date.now() - hiddenAt);
    hiddenAt = null; beat = Date.now();
  };
  function interrupted(ms) {
    rec.diag && rec.diag.event('gap', ms);
    const len = ms < 90000 ? Math.round(ms / 1000) + ' s' : Math.round(ms / 60000) + ' min';
    const nb = dash.querySelector('#dnote');
    // non si copre un avviso importante (allarme di un amico): basta un messaggio breve
    if (!nb || (!nb.hidden && !nb.classList.contains('ok'))) { toast($t`Registrazione ferma per ${len}`, 5000); return; }
    dashNote(dash, `<b>${$t`Registrazione ferma per ${len}`}</b><span>${$t('Lo schermo si è spento o Piega era in secondo piano: in quel tratto mancano i dati.')}${crash ? ' ' + $t('Nemmeno il rilevamento caduta ha funzionato.') : ''}${session || followToken ? ' ' + $t('La tua posizione non è arrivata a chi ti segue.') : ''} ${$t('Tieni Piega aperta sul supporto.')}</span><span class="row"><button class="btn sm" id="gapOk">Ok</button></span>`);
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
  // percorso da seguire (js/route.js): la linea davanti sulla mappa e quanto manca
  let fol = route ? new RouteFollower(route.line, { kind: route.kind }) : null, lost = 0;
  if (fol) road.route(fol.line);
  function follow(s, heading) {
    const st = fol.update(s.la, s.lo, s.s > 8 ? heading : null), say = t => { if (nar && !talk?.busy && !document.querySelector('.alarm')) speak(t); };
    road.route(fol.line, st.i); ui.route(st, heading);
    // fuori strada per qualche secondo: lo si dice una volta sola, finché non si rientra
    if (st.begun && !st.on) { if (++lost === 4) say($t('Fuori percorso')); } else { if (lost >= 4 && st.on) say($t('Sei sul percorso')); lost = 0; }
    if (st.end) { fol = null; say($t('Percorso finito')); clearRoute(); setTimeout(() => { road.route(null); ui.route(null); }, 20000); }
  }
  // registrazione diagnostica: copia dei dati grezzi (calibrazione letta adesso, prima che il
  // registratore la aggiorni)
  diagLog = diag ? await startDiag({ owner: me.id, crash, resumed: !!resume, group: !!session, cal: loadCalibration(), gyro: loadGyroOrder() }).catch(() => null) : null;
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
      // chi parla in linea ha la precedenza sulla voce di Piega
      if (vo?.say && !talk?.busy && !document.querySelector('.alarm')) speak(vo.say);
      if (s.t - lastMap >= 1000) { lastMap = s.t; road.me(s.la, s.lo, r.heading, s.s); if (fol) follow(s, r.heading); if (gs) road.ghost(gs.on ? gs.pos : null, gs.heading); }
      grp && grp.me(s, r);
      // chi segue il link vede il cruscotto: 10 istanti al secondo, mandati a pacchetti ogni secondo
      if (feed) {
        feedBuf.push([Math.round(s.t), Math.round(lean * 10) / 10, Math.round(s.s), Math.round(s.gx * 100) / 100, Math.round(s.gy * 100) / 100]);
        if (s.t - lastFeed >= 1000) {
          lastFeed = s.t;
          if (feed.watchers) feed.send({ b: feedBuf, mx: [Math.round(maxL * 10) / 10, Math.round(maxR * 10) / 10], vm: Math.round(vmax), gm: Math.round(gmax * 100) / 100, d: Math.round(distM), la: s.la, lo: s.lo, hd: r.heading == null ? null : Math.round(r.heading), ok: !!(r.sensorsActive && r.cal), vo: talk?.radio?.state === 'on' });
          feedBuf = [];
        }
      }
      const go1 = r.autoProgress, pill = el('gpsOnly');
      pill.hidden = r.sensorsActive && !!r.cal;
      if (!pill.hidden) {
        pill.textContent = go1 ? $t`Mi calibro ${go1[0]}/${go1[1]}` : $t('Solo GPS');
        pill.title = go1 ? $t('Vai dritto per qualche secondo: poi compaiono piega e forze G') : $t('Sensori di movimento non attivi: niente piega, forze G e rilevamento caduta');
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
      if (st.autocal) { toast(st.autocal === 'new' ? $t('Calibrato: da adesso misuro la piega') : $t('Il telefono si è spostato: mi sono ricalibrato'), 4000); return; }
      const acc = st.accuracy;
      if (st.gpsError) { el('gpsDot').className = 'dot'; el('gpsTxt').textContent = st.gpsError; return; }
      if (acc != null) {
        el('gpsDot').className = 'dot ' + (acc <= 10 ? 'ok' : acc <= 30 ? 'mid' : '');
        el('gpsTxt').textContent = acc > 50 ? $t('GPS debole') : `GPS ±${Math.round(acc)} m`;
      }
    },
    onCrash: () => crashAlarm({ rec, session, notifyIds, followToken }),
  });
  // compagni dell'uscita: dove sono, quanto distano, allarmi
  const grp = session ? groupTracker(dash, session, road, () => talk?.people || []) : null;
  dash._grp = grp;
  // voce: coi compagni dell'uscita, o con chi segue il link
  talk = canTalk ? radioButton(dash.querySelector('#talk'), {
    make: onChange => new Radio({ channel: api.voiceChannel(session ? { session_id: session.id } : { token: followToken }), uid: me.id, name: me.profile?.display_name || $t('Pilota'), onChange }),
    onPeople: list => { if (grp) grp.voice(); else dash.querySelector('#glist').innerHTML = list.map(voiceItem).join(''); },
  }) : null;
  if (radio) talk?.on();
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
  if (diagLog) { diagLog.meta.rideT0 = rec.t0; diagLog.event('schermo', [awake()]); diagLog.flush(); }
  // Lo schermo può spegnersi (blocco rifiutato, risparmio energetico): lo si dice finché non torna o finché si è letto. Il tocco su
  // «Riprova» basta da sé: awake.js lo richiede a ogni tocco. Un allarme sullo stesso riquadro ha la precedenza.
  let dim = 0, told = false;
  const sleepy = () => {
    const nb = dash.querySelector('#dnote'), mine = nb.dataset.k === 'schermo' && !nb.hidden;
    dim = awake() ? 0 : dim + 1;
    if (!dim) { if (mine) nb.hidden = true; return; }
    if (dim < 3 || told || !nb.hidden || document.visibilityState !== 'visible') return;
    dashNote(dash, `<b>${$t('Lo schermo può spegnersi')}</b><span>${addFromShare ? $t('E a schermo spento la registrazione si ferma. Se «Riprova» non basta, in Impostazioni, Schermo e luminosità, metti Blocco automatico su Mai.') : $t('E a schermo spento la registrazione si ferma. Se «Riprova» non basta, allunga lo spegnimento automatico nelle impostazioni del telefono.')}</span><span class="row"><button class="btn sm primary" id="awTry">${$t('Riprova')}</button><button class="btn sm" id="awOk">${$t('Ho visto')}</button></span>`, { k: 'schermo' });
    nb.querySelector('#awTry').onclick = () => { nb.hidden = true; dim = 0; };
    nb.querySelector('#awOk').onclick = () => { nb.hidden = told = true; };
  };
  // battito ogni secondo: se la pagina è rimasta ferma senza che il sistema lo dicesse (succede su
  // Android) lo si scopre qui; e se il GPS tace da qualche secondo, l'indicatore lo mostra
  const heart = setInterval(() => {
    const now = Date.now();
    if (now - beat > 15000 && document.visibilityState === 'visible' && !hiddenAt) interrupted(now - beat);
    beat = now; sleepy();
    const quiet = rec.lastFix ? performance.now() - rec.lastFix.t : 0;
    if (quiet > 6000) { el('gpsDot').className = 'dot'; el('gpsTxt').textContent = $t`GPS perso da ${quiet < 90000 ? Math.round(quiet / 1000) + ' s' : Math.round(quiet / 60000) + ' min'}`; }
  }, 1000);
  await idb.setMeta('rec', { t0: rec.t0, active: true, owner: me.id, session_id: session?.id || null, session: session && { id: session.id, name: session.name, group_id: session.group_id, groups: session.groups }, shareLive, crash, diag: !!diag, notifyIds, followToken, ghost, voice, radio, route: !!route });

  if (followToken) el('shareLink').onclick = () => share({ title: $t('Dove sono'), text: $t`Segui il mio giro in moto su Piega`, url: location.origin + location.pathname + '#/segui/' + followToken });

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
    talk?.stop();
    road.stop();
    feed && feed.stop();
    releaseAwake();
    releaseOrient();
    document.removeEventListener('visibilitychange', onVis);
    if (session || followToken) api.stopPosition().catch(() => {});
    dash.remove(); toast('');
    window.removeEventListener('popstate', onPop); await offDash();
    await saveDialog({ t0, samples, session, quality, ghost: ghosts && ghosts.summary() });
  }
}

// --------------------------------------------------------------- compagni durante il giro
// Sulla mappa del cruscotto (la stessa di quando si va da soli) e, sopra la mappa, i più vicini
// con distanza e freccia rispetto a dove stai andando.
function groupTracker(dash, session, road, inVoice) {
  const q = sel => dash.querySelector(sel);
  let members = [], rows = [], alerts = [], mine = null, heading = null, lastDraw = 0, closed = false, alone = 1;       // alone: da quante letture non c'è nessuno in vista
  const colorOf = {}, warned = new Set(), quiet = new Set();
  api.groupMembers(session.group_id).then(m => {
    members = m; m.forEach((x, i) => { colorOf[x.user_id] = RIDER_COLORS[i % RIDER_COLORS.length]; }); draw();
  }).catch(() => {});
  const nameOf = p => p.profiles?.display_name || members.find(m => m.user_id === p.user_id)?.profiles?.display_name || $t('Compagno');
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
      box.innerHTML = `<b>${$t`${esc(al.profiles?.display_name || $t('Un compagno'))} potrebbe essere caduto`}</b><span>${d != null ? $t`${kmTxt(d)} da te` + ' · ' : ''}${fmtTime(al.created_at)}</span>
        <span class="row">${al.lat != null ? `<button class="btn sm" id="alSee">${$t('Vedi sulla mappa')}</button><a class="btn sm primary" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${al.lat},${al.lon}">${$t('Portami lì')}</a>` : ''}</span>`;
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
      if (!q('#dnote').hidden) continue;                 // riquadro occupato: lo si dirà appena si libera
      quiet.add(p.user_id);
      const nb = dashNote(dash, `<b>${esc(nameOf(p))} ${staleText(p.updated_at)}</b><span>${$t`Stava andando a ${fmtInt(p.speed)} km/h${d != null ? $t`, ultima posizione a ${kmTxt(d)} da te` : ''}. Può avere l'app chiusa o lo schermo spento, o essere senza rete.`}</span><span class="row"><button class="btn sm" id="qSee">${$t('Vedi sulla mappa')}</button><button class="btn sm" id="qOk">Ok</button></span>`);
      nb.querySelector('#qOk').onclick = () => { nb.hidden = true; };
      nb.querySelector('#qSee').onclick = () => { nb.hidden = true; road.overview([[p.lat, p.lon]]); };
      try { navigator.vibrate && navigator.vibrate(200); } catch {}
    }
    // i tre più vicini sopra la mappa; gli altri solo sulla mappa
    const top = list.slice(0, 3);
    const vo = inVoice(), of = id => vo.find(v => v.uid === id);
    q('#glist').innerHTML = top.map(({ p, d, rel, age }) => `<div class="gitem${age > STALE_S ? ' stale' : ''}${of(p.user_id)?.talking ? ' talk' : ''}" style="--c:${colorOf[p.user_id] || '#fff'}">
        <span class="marker-dot" style="background:${colorOf[p.user_id] || '#fff'}"></span><b>${esc(nameOf(p))}</b>${of(p.user_id) ? (of(p.user_id).muted ? I.micoff : I.mic) : ''}
        <span class="gd">${rel != null ? arrow(rel) : ''}${d != null ? kmTxt(d) : '–'}</span></div>`).join('')
      + (list.length > 3 ? `<div class="gitem more">+${list.length - 3}</div>` : '')
      + (!list.length ? `<div class="gitem none">${closed ? $t('Uscita chiusa') : $t('Nessun compagno in giro')}</div>` : '')
      + vo.filter(v => !top.some(t => t.p.user_id === v.uid)).slice(0, 4).map(voiceItem).join('');
    road.others(list.map(({ p, age }) => ({ id: p.user_id, lat: p.lat, lon: p.lon, color: colorOf[p.user_id] || '#fff', name: nameOf(p), stale: age > STALE_S })));
  }

  const load = async () => {
    const [pos, al] = await Promise.all([api.sessionPositions(session.id).catch(() => null), api.sessionAlerts(session.id).catch(() => null)]);
    if (pos) rows = pos.filter(p => p.user_id !== me.id);
    // Nessuno in vista: l'uscita può essere stata chiusa, e da lì in poi le posizioni non si vedono più. Si guarda appena spariscono e
    // poi ogni mezzo minuto: chi finisce prima smette di trasmettere, e l'uscita la chiude dopo. Un messaggio breve, e la scritta resta
    // al posto dei compagni (il riquadro sulla mappa è degli allarmi)
    if (rows.length) alone = 0;
    else if (pos && !closed && alone++ % 3 === 0) {
      const s = await api.getSession(session.id).catch(() => undefined);
      if (s === undefined) alone = 0;                    // niente rete: si richiede al prossimo giro
      else if (!s || s.ended_at) { closed = true; toast($t('L\'uscita è stata chiusa: non vi vedete più sulla mappa. Il tuo giro continua.'), 8000); }
    }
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
    voice: () => draw(),
    stop() { clearInterval(timer); },
  };
}

// --------------------------------------------------------------- fantasma
// Porta al cuore del confronto (js/ghost.js) i giri che passano dalla zona in cui si è: alla partenza
// e poi, se non si sta seguendo nessuno, ogni 5 km. Tutto in sottofondo: se la rete manca valgono i
// giri già sul telefono, e senza giri la riga del cruscotto lo dice.
export const GHOSTS = 6;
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
  return `<div class="vote-sum"><b>${t < 60 ? fmt1(t) + ' s' : fmtDur(t)}</b><p>${g.gap >= 0 ? $t`di vantaggio sul fantasma in ${fmtKm(g.meters)} km di strada in comune, soste escluse.` : $t`di ritardo sul fantasma in ${fmtKm(g.meters)} km di strada in comune, soste escluse.`}${g.curves ? ' ' + $t`Più svelto in ${curvesText(g.faster)} su ${g.curves}.` : ''}</p></div>`;
}

// Giro finito senza salvarlo: si torna dove si era prima della partenza (chi ha ripreso un giro interrotto è già lì)
const starting = () => /^#\/registra/.test(location.hash), leave = () => { if (starting()) goBack('#/'); };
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
    toast($t('Giro troppo corto: non salvato.'));
    return leave();
  }
  const d = new Date(t0);
  const defTitle = session ? session.name : $t`Giro del ${d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' })}`;
  const st = stats(samples), lean = Math.max(st.max_lean_left, st.max_lean_right);
  sheet(`<form id="sv" class="stack"><h2>${$t('Salva il giro')}</h2>
    <p class="sub">${[`${fmtKm(st.distance_m)} km`, fmtDur(st.duration_s), lean >= 1 && $t`piega ${fmtInt(st.max_lean_left)}° a sinistra, ${fmtInt(st.max_lean_right)}° a destra`].filter(Boolean).join(' · ')}</p>
    ${ghost ? ghostSummary(ghost) : ''}
    <label class="f">${$t('Titolo')}<input type="text" id="tt" maxlength="100" value="${esc(defTitle)}"></label>
    ${session ? `<p class="small muted">${$t('Il giro sarà visibile a tutto il gruppo.')}</p>` : `<label class="f">${$t('Chi può vederlo')}<select id="vis"><option value="private">${$t('Solo io (posso condividerlo dopo)')}</option><option value="public">${$t('Pubblico: chiunque lo trova in Esplora')}</option></select></label>`}
    ${bikes.length ? `<label class="f">${$t('Moto')}<select id="bk">${bikes.map((b, i) => `<option value="${b.id}" ${lastBike === b.id || (!bikes.some(x => x.id === lastBike) && lastBike !== 'none' && !i) ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}<option value="" ${lastBike === 'none' ? 'selected' : ''}>${$t('Nessuna di queste')}</option></select></label>` : ''}
    ${cutMin ? `<p class="small muted">${cutMin === 1 ? $t('Ho tolto un minuto da fermo all\'inizio e alla fine.') : $t`Ho tolto ${cutMin} minuti da fermo all'inizio e alla fine.`}</p>` : ''}
    <div class="row end"><button type="button" class="btn danger" id="drop">${$t('Scarta')}</button><button class="btn primary grow">${$t('Salva')}</button></div></form>`,
    (el, close) => {
      el.querySelector('#drop').onclick = async () => {
        if (!(await confirmBox($t('Scartare il giro? Non si potrà recuperare.'), $t('Scarta'), true))) return;
        await idb.clearChunks(); await idb.delMeta('rec'); close(); leave();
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
        toast(navigator.onLine ? $t('Giro salvato') : $t('Salvato sul telefono: verrà caricato appena c\'è rete.'));
        // la pagina del giro si apre già col confronto contro il fantasma (rides.js)
        if (ghost && ghost.refs.length === 1) sessionStorage.setItem('piega_cmp', id + '|' + ghost.refs[0]);
        go('#/giro/' + id, { replace: starting() });       // al posto della partenza: Indietro non riporta a «Via»
      };
    }, { modal: true });
}

// Registrazione interrotta (pagina chiusa, telefono riavviato): si recupera.
// Restituisce true se c'è una registrazione in corso o da riprendere.
export async function checkInterrupted() {
  if (document.querySelector('.dash:not(.follow)')) return true;
  const meta = await idb.getMeta('rec').catch(() => null);
  if (!meta || !meta.active || (meta.owner && meta.owner !== me.id)) return false;       // il giro di un altro account non si tocca
  const chunks = await idb.allChunks();
  const n = chunks.reduce((s, c) => s + c.length, 0);
  if (!n) { await idb.delMeta('rec'); return false; }
  readyAwake();
  // se non si riprende, la posizione live di quel giro va spenta
  const stopLive = () => { if (meta.shareLive || meta.session_id) api.stopPosition().catch(() => {}); };
  // l'uscita di gruppo in cui si era: se la rete non c'è o non risponde vale quella di quando si è partiti
  const outing = async () => (meta.session_id ? api.soon(api.getSession(meta.session_id), meta.session || null) : null);
  sheet(`<h2>${$t('Registrazione interrotta')}</h2><p>${$t`Il giro iniziato ${new Date(meta.t0).toLocaleString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} non è stato fermato: i dati fino all'interruzione ci sono.`}</p>
    <div class="stack"><button class="btn primary" id="res">${$t('Riprendi a registrare')}</button><button class="btn" id="sav">${$t('Fermalo e salvalo')}</button><button class="btn danger" id="dis">${$t('Scartalo')}</button></div>`,
    (el, close) => {
      el.querySelector('#res').onclick = async () => {
        keepAwake(); close();
        if (meta.voice) prime();
        const session = await outing(), route = meta.route ? await getRoute() : null;
        startRide(document.querySelector('#app'), { route, radio: !!meta.radio, session: session && !session.ended_at ? session : null, shareLive: meta.shareLive, crash: meta.crash !== false, diag: !!meta.diag, ghost: meta.ghost, voice: meta.voice, notifyIds: meta.notifyIds || [], followToken: meta.followToken, resume: true });
      };
      el.querySelector('#sav').onclick = async () => {
        close(); stopLive(); await offDash();
        const session = await outing();
        saveDialog({ t0: meta.t0, samples: finishStored(chunks.flat()), session });
      };
      el.querySelector('#dis').onclick = async () => {
        if (!(await confirmBox($t('Scartare il giro interrotto?'), $t('Scarta'), true))) return;
        await idb.clearChunks(); await idb.delMeta('rec'); close(); stopLive(); offDash();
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
  box.innerHTML = `<h1>${test ? $t('Prova allarme') : $t('Sei caduto?')}</h1><div class="count" id="cnt">${left}</div><p>${test ? $t('È solo una prova: allo zero non viene avvisato nessuno.') : (session ? $t('Allo zero avviso il gruppo con la tua posizione.') : (notifyIds && notifyIds.length ? $t('Allo zero avviso le persone che hai scelto, con la tua posizione.') : $t('Non hai scelto nessuno da avvisare: allo zero non parte nessun avviso.')))}</p><button class="cancel" id="ok">${$t('STO BENE')}</button>`;
  document.body.appendChild(box);
  const tick = setInterval(async () => {
    left--; box.querySelector('#cnt').textContent = left;
    try { navigator.vibrate && navigator.vibrate([400, 100, 400]); } catch {}
    if (ctx) beep(ctx);
    if (left <= 0 && !done) { done = true; clearInterval(tick); send(); }
  }, 1000);
  box.querySelector('#ok').onclick = () => { done = true; clearInterval(tick); rec?.diag && rec.diag.event('alarm', 'cancel'); box.remove(); ctx && ctx.close(); toast($t('Allarme annullato')); };

  async function send() {
    ctx && ctx.close();
    rec?.diag && rec.diag.event('alarm', test ? 'test' : 'sent');
    if (test) { box.remove(); toast($t('Prova finita: nessun avviso inviato.')); return; }
    const p = rec?.pos || [null, null];
    // stesso id a ogni tentativo: dopo una caduta la rete può mancare, si riprova finché non parte
    const id = crypto.randomUUID();
    let retry = null;
    const attempt = async () => {
      box.innerHTML = $t('<h1>Invio avviso…</h1>');
      try {
        const { result } = await api.raiseAlert({ id, session_id: session?.id, lat: p[0], lon: p[1], notify_ids: notifyIds, follow_token: followToken });
        box.classList.add('sent');
        box.innerHTML = `<h1>${$t('Avviso inviato')}</h1><p>${result && result.notified ? (result.notified === 1 ? $t('Avvisata una persona.') : $t`Avvisate ${result.notified} persone.`) : $t('Nessuno da avvisare.')}</p><button class="cancel" id="fine">${$t('STO BENE')}</button><button class="btn" id="keep">${$t`Lascia l'avviso aperto`}</button>`;
        box.querySelector('#fine').onclick = async () => { await api.resolveAlert(id, true).catch(() => {}); box.remove(); toast($t('Ho avvisato che stai bene.')); };
        box.querySelector('#keep').onclick = () => box.remove();
      } catch (e) {
        box.innerHTML = `<h1>${$t('Avviso non inviato')}</h1><p>${esc(api.errText(e))}</p><p>${$t('Riprovo tra 15 secondi.')}</p><button class="cancel" id="x">${$t('STO BENE')}</button>`;
        retry = setTimeout(attempt, 15000);
        box.querySelector('#x').onclick = () => {
          clearTimeout(retry); box.remove(); toast($t('Avviso annullato'));
          api.resolveAlert(id, false).catch(() => {});  // l'allarme può essere già stato inserito
        };
      }
    };
    attempt();
  }
}
