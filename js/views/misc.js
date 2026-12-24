// Accesso, avvisi, allarme, segui un amico.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, sheet, pwField, fmtDate, ago, staleText, I, LOGO, emptyBox, linkRow } from '../ui.js';
import { nav, topbar, afterLogin, setUnread, refresh } from '../app.js';
import { Radio, radioSupported, radioButton, voiceItem } from '../radio.js';
import { cockpitHTML, cockpitUI, roadMap } from '../cockpit.js';
import { makeMap, dotIcon } from '../map.js';
import { inviteBox, answerInvites } from './groups.js';
import { $t, LANG, LANGS, setLang } from '../i18n.js';

// Che cosa fa Piega, per chi arriva da fuori: cinque righe e il filmato. Solo cose che ci sono davvero.
const PITCH = [
  [$t('La piega si misura'), $t('Dal giroscopio del telefono, curva per curva, col margine dichiarato. Non è calcolata dalla velocità.')],
  [$t('Il tuo fantasma sulla strada'), $t('Il giro migliore corre davanti a te sul cruscotto; nel casco senti gradi e distacco.')],
  [$t('Rivederla in 3D'), $t('La tua moto sulla strada vera, e il pilota che si sporge quanto ti sei sporto tu. Anche con tre giri insieme, e da scaricare come video.')],
  [$t('Dove andare a curvare'), $t('Quasi 3.000 strade scelte dalla loro forma in tutta Italia, e giri ad anello già pronti da casa tua.')],
  [$t('In gruppo'), $t('Vi vedete sulla mappa, vi parlate nel casco, e se uno cade gli altri lo sanno.')],
];
const say = L => `<dl class="say">${L.map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('')}</dl>`;
// Che cosa si salva e chi lo vede: lo legge chi sta per iscriversi e chi è già dentro (Impostazioni, «I tuoi dati»).
// Se cambia una regola di accesso o un servizio esterno, cambia anche qui.
export const dataNotes = () => say([
  [$t('I giri sono privati'), $t('Gli altri piloti non li vedono finché non ne rendi pubblico uno, lo condividi o ne mandi il link. Quelli fatti in un\'uscita li vede il gruppo. Ciò che dice il coach lo vedi solo tu, anche se il giro è pubblico.')],
  [$t('La posizione dal vivo'), $t('La vedono il gruppo finché l\'uscita è aperta, chi ha il tuo link «Segui» e chi hai scelto di avvisare se cadi. A fine giro si spegne; se in quel momento manca la rete resta l\'ultimo punto, per dodici ore al massimo.')],
  [$t('Il tuo nome'), $t('Nome utente e nome visibile li può vedere chiunque sia iscritto: servono per invitarti in un gruppo o mandarti un giro.')],
  [$t('Chi gestisce Piega'), $t('Nel suo pannello vede nomi utente e ultimo accesso, numeri e titoli dei giri, gli allarmi di caduta col punto, e le registrazioni dei sensori che mandi tu. Ha le chiavi del database: potrebbe leggere anche il resto.')],
  [$t('Servizi esterni'), $t('Mappe, paesi, rilievo e meteo arrivano da OpenStreetMap, OpenFreeMap, Mapterhorn, Amazon e Open-Meteo: ricevono la zona, mai il tuo nome. La voce non si registra: va da un telefono all\'altro, quindi chi parla con te può risalire al tuo indirizzo di rete; per trovarsi usano server di Cloudflare e Google.')],
  [$t('Dove stanno'), $t('In un database in Irlanda, su Supabase. Niente pubblicità, niente statistiche su chi visita.')],
]);
export async function viewAuth(app) {
  if (me.id) return go('#/', { replace: true });
  let mode = 'login';
  app.innerHTML = `<div class="auth"><div class="aform"><div class="logo">${LOGO}</div><h1>Piega</h1>
      <p class="lead">${$t('Quanto pieghi, misurato dal telefono sul manubrio. Gratis.')}</p><div id="abox"></div></div>
    <section class="pitch" aria-label="${$t('Che cosa fa Piega')}"><video src="media/piega.mp4" poster="media/piega.jpg" preload="none" controls playsinline aria-label="${$t('Piega in un minuto e mezzo')}"><track kind="${LANG === 'it' ? 'captions' : 'subtitles'}" srclang="${LANG}" label="${LANGS.find(l => l[0] === LANG)[1]}" src="media/piega.${LANG}.vtt"${LANG === 'it' ? '' : ' default'}></video>
      ${say(PITCH)}</section></div>`;
  const draw = () => {
    $('#abox').innerHTML = `<div class="seg" role="group" aria-label="${$t('Accesso')}">${[['login', $t('Accedi')], ['signup', $t('Crea account')]].map(([k, t]) => `<button data-m="${k}" class="${mode === k ? 'on' : ''}" aria-pressed="${mode === k}">${t}</button>`).join('')}</div>
      <form id="af" class="stack">
        <label class="f">${$t('Nome utente')}<input type="text" id="u" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" required></label>
        ${mode === 'signup' ? `<label class="f">${$t('Nome visibile agli altri')}<input type="text" id="dn" autocomplete="nickname" enterkeyhint="next" maxlength="40" placeholder="${$t('Come ti chiamano in gruppo')}"></label>` : ''}
        ${pwField('p', $t('Password'), mode === 'login' ? 'current-password' : 'new-password')}
        ${mode === 'signup' ? `<p class="small muted">${$t`Niente email: appena creato l'account ricevi un codice di recupero da conservare, che ti serve se dimentichi la password. <button type="button" class="lnk" id="what">Che cosa salva Piega e chi lo vede</button>`}</p>` : ''}
        <p class="err small" id="ae" role="alert"></p>
        <button class="btn primary go"><span>${mode === 'login' ? $t('Accedi') : $t('Crea account')}</span>${I.go}</button>
      </form>
      ${mode === 'login' ? `<button type="button" class="btn ghost block" id="forgot">${$t('Password dimenticata?')}</button>` : ''}
      <p class="langs" role="group" aria-label="${$t('Lingua')}">${LANGS.map(([k, t]) => `<button type="button" class="lnk" lang="${k}" data-lang="${k}" ${k === LANG ? 'aria-current="true"' : ''}>${t}</button>`).join(' ')}</p>`;
    $$('#abox [data-lang]').forEach(b => b.onclick = () => setLang(b.dataset.lang));
    $$('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); });
    const fg = $('#forgot'); if (fg) fg.onclick = () => forgotPassword($('#u').value.trim());
    if ($('#what')) $('#what').onclick = () => sheet(`<h2>${$t('I tuoi dati')}</h2>${dataNotes()}`);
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
          if (code) await showRecoveryCode(code, $t('Account creato.'));
        }
        afterLogin();
      } catch (er) { $('#ae').textContent = api.errText(er); btn.disabled = false; }
    };
  };
  draw();
}

// Il codice si vede solo qui, una volta: niente chiusura toccando fuori dal pannello.
export function showRecoveryCode(code, intro = '') {
  return new Promise(res => sheet(`<h2>${$t('Codice di recupero')}</h2>
    <p>${$t`${esc(intro)} Se dimentichi la password, con questo codice ne imposti una nuova. <b>Conservalo adesso</b> (screenshot o note): non lo vedrai più.`}</p>
    <div class="code long">${esc(code)}</div>
    <div class="stack"><button class="btn" id="copy">${$t('Copia il codice')}</button><button class="btn primary" id="done">${$t`L'ho conservato`}</button></div>`,
    (el, close) => {
      el.querySelector('#copy').onclick = async () => {
        try { await navigator.clipboard.writeText(code); toast($t('Codice copiato')); } catch { toast($t('Copia non riuscita: scrivilo a mano.')); }
      };
      el.querySelector('#done').onclick = () => { close(); res(); };
    }, { modal: true }));
}

function forgotPassword(username = '') {
  sheet(`<form id="rf" class="stack"><h2>${$t('Nuova password')}</h2>
    <p class="small muted">${$t`Ti serve il codice di recupero avuto quando hai creato l'account (o l'ultimo generato nelle impostazioni).`}</p>
    <label class="f">${$t('Nome utente')}<input type="text" id="ru" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required value="${esc(username)}"></label>
    <label class="f">${$t('Codice di recupero')}<input type="text" id="rc" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" required></label>
    ${pwField('rp', $t('Nuova password'), 'new-password')}
    <p class="err small" id="re" role="alert"></p>
    <p class="small muted">${$t`Non hai il codice? Se nella pagina di un tuo gruppo hai permesso a chi l'ha creato di reimpostare la tua password, chiedilo a quella persona.`}</p>
    <div class="row end"><button type="button" class="btn grow" data-close>${$t('Annulla')}</button><button class="btn primary grow">${$t('Imposta')}</button></div></form>`,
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
          if (code) await showRecoveryCode(code, $t('Password cambiata. Il codice che hai usato non vale più: ecco quello nuovo.'));
          else toast($t('Password cambiata. Crea un nuovo codice di recupero nelle impostazioni.'), 5000);
          afterLogin();
        } catch (er) { err.textContent = api.errText(er); btn.disabled = false; }
      };
    }, { modal: true });
}

export async function viewNotifications(app) {
  const [list, invites] = await Promise.all([api.notifications(), api.soon(api.myInvites(), [])]);
  // un invito ancora da accettare è già in cima, coi suoi comandi: l'avviso che lo annunciava sarebbe un doppione
  const twin = n => n.kind === 'invite' && invites.some(i => Math.abs(new Date(i.created_at) - new Date(n.created_at)) < 60e3), shown = list.filter(n => !twin(n));
  const card = n => `<a class="item${n.read ? '' : ' new'}" href="${esc(n.url || '#/notifiche')}"><div class="grow"><div class="t wrap${/caduta/i.test(n.title) ? ' bad' : ''}">${esc(n.title.replace(/^[^\p{L}\p{N}]+/u, ''))}</div><div class="s wrap">${esc(n.body)}</div><div class="s">${ago(n.created_at)}</div></div></a>`;
  app.innerHTML = `<div class="page narrow">${topbar($t('Avvisi'))}
    <div id="pushBox"></div>
    ${invites.map(inviteBox).join('')}
    ${shown.length ? `<div class="list one">${shown.map(card).join('')}</div>` : invites.length ? '' : emptyBox($t('Nessun avviso. Qui trovi inviti nei gruppi, uscite avviate, giri che ti hanno mandato e allarmi di caduta dei compagni.'))}
  </div>${nav('bell')}`;
  answerInvites();
  api.markRead().then(() => setUnread(0));
  // l'iscrizione agli avvisi si controlla dopo: l'elenco non aspetta
  api.pushState().catch(() => null).then(ps => {
    const el = $('#pushBox'); if (ps !== 'off' || !el) return;
    el.innerHTML = `<div class="banner info">${$t`Con l'app chiusa qui non arriva niente, nemmeno l'allarme se un compagno cade.`}<span class="row"><button class="btn sm primary">${$t('Accendi gli avvisi')}</button></span></div>`;
    el.querySelector('button').onclick = async e => { e.target.disabled = true; try { await api.subscribePush(); toast($t('Avvisi accesi')); } catch (er) { toast(api.errText(er)); } refresh(); };
  });
}

export async function viewAlert(app, { params: [id] }) {
  const a = await api.getAlert(id);
  if (!a) { app.innerHTML = `<div class="page narrow">${topbar($t('Allarme'), '#/notifiche')}${emptyBox($t('Allarme non trovato.'))}</div>${nav('bell')}`; return; }
  const own = a.user_id === me.id, open = a.status === 'sent';
  const name = a.profiles?.display_name || $t('Un compagno');
  app.innerHTML = `<div class="page narrow">${topbar(open ? $t('Possibile caduta') : $t('Allarme chiuso'), '#/notifiche')}
    <h2>${esc(name)}, ${ago(a.created_at)}</h2>
    <p>${open ? own ? $t('Il tuo telefono ha rilevato un urto e nessuno ha annullato l\'allarme entro 30 secondi.') : $t('Il suo telefono ha rilevato un urto e nessuno ha annullato l\'allarme entro 30 secondi.') : $t`Ha segnalato di stare bene, o qualcuno ha chiuso l'allarme.`} <span class="muted">${fmtDate(a.created_at)}.</span></p>
    ${open ? `<div class="banner alert">${own ? $t('Se hai bisogno di aiuto chiama i soccorsi.') : $t('Se non risponde chiama i soccorsi.')}${a.lat != null ? ' ' + $t('La posizione da dare è qui sotto.') : ''}<a class="btn" href="tel:112">${$t('Chiama il 112')}</a></div>` : ''}
    ${a.lat != null ? `<div class="map" id="map"></div><p class="coord">${a.lat.toFixed(5)}, ${a.lon.toFixed(5)}</p>` : `<p class="banner">${$t('Posizione non disponibile.')}</p>`}
    <div class="stack acts">${a.lat != null ? `<a class="btn ${open ? 'primary' : ''}" href="https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lon}" target="_blank" rel="noopener">${I.pin} ${$t('Portami lì')}</a>` : ''}
    ${open ? `<button class="btn" id="res">${own ? $t('Sto bene: chiudi l\'allarme') : $t('L\'ho raggiunto: chiudi l\'allarme')}</button>` : ''}</div>
    ${a.follow_token && !own || a.session_id ? `<div class="setl">${a.follow_token && !own ? linkRow('#/segui/' + a.follow_token, $t('Dov\'è adesso'), $t('In diretta')) : ''}${a.session_id ? linkRow('#/uscita/' + a.session_id, $t('L\'uscita di gruppo'), $t('Apri')) : ''}</div>` : ''}
  </div>${nav('bell')}`;
  let map = null;
  if (a.lat != null) {
    map = makeMap($('#map')); map.setView([a.lat, a.lon], 15);
    L.marker([a.lat, a.lon], { icon: dotIcon('#b42318', esc(name)) }).addTo(map);
  }
  const r = $('#res');
  if (r) r.onclick = async () => { await api.resolveAlert(id, own); toast($t('Allarme chiuso')); refresh(); };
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
    mode: $t('Diretta'),
    bar: `<span><i class="dot" id="lnk"></i><span id="who">${$t('Collegamento…')}</span></span><span class="num" id="clock">–</span><span>${me.id ? `<a class="pill" href="#/">${$t('Chiudi')}</a>` : `<span class="pill">Piega</span>`}</span>`,
    acts: `<p class="small fstate" id="st">${$t('Aspetto i dati del giro…')}</p><button class="btn" id="talk" hidden></button><a class="btn" id="nav" target="_blank" rel="noopener" hidden>${$t('Portami lì')}</a>`,
  });
  // sul body, come il cruscotto del pilota (sopra la fascia della barra di stato)
  document.body.appendChild(dash);
  const ui = cockpitUI(dash), road = roadMap(dash.querySelector('#road'));
  const ro = new ResizeObserver(() => dash.classList.toggle('land', dash.clientWidth > dash.clientHeight));
  ro.observe(dash);
  // la voce c'è solo se il pilota l'ha accesa: chi guarda entra con un tocco
  const talk = radioSupported() ? radioButton(dash.querySelector('#talk'), {
    make: onChange => new Radio({ channel: api.voiceChannel({ token }), uid: me.id, name: me.profile?.display_name || $t('Chi ti segue'), onChange }),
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
    if (talk) dash.querySelector('#talk').hidden = !p.vo && (talk.radio?.state || 'off') === 'off';      // finché sono in linea resta: serve a uscire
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
    $('#who').textContent = p ? p.display_name : live ? $t('In diretta') : $t('Collegamento…');
    dash.classList.toggle('still', !live);
    $('#st').innerHTML = live ? $t('In diretta') : !p ? (info === false ? $t('Link non valido o condivisione finita.') : $t('Aspetto i dati del giro…'))
      : !p.active ? $t('Ha finito il giro. Il punto sulla mappa è l\'ultimo ricevuto.')
      : staleText(p.updated_at) ? $t`<span style="color:var(--warn)">${staleText(p.updated_at)}</span>: app chiusa o in secondo piano, schermo spento o niente rete.`
      : $t`Posizione ogni 10 s · ${ago(p.updated_at)}`;
  }
  const load = async () => {
    const p = await api.followPosition(token).catch(() => undefined);
    if (p === undefined) { if (!lastMsg) $('#st').textContent = $t('Connessione assente: riprovo tra poco.'); return; }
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
