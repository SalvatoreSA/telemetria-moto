// Home: partire, l'ultimo giro, il mese in corso, una strada da provare, le moto. Ogni blocco è una porta
// verso la sua pagina: qui solo il numero che conta. Lettura non riuscita e «nessun giro» sono due cose diverse.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, fmtKm, fmtInt, fmt1, ago, I, LOGO, countUp, leanStrip, leanTrend, afterPaint, isComputer, isStandalone, addFromShare, installer } from '../ui.js';
import { nav, refresh } from '../app.js';
import { rideItem } from './rides.js';
import { inviteBox, answerInvites } from './groups.js';
import { dueServices } from '../garage.js';
import { bikeIcon } from '../bikes.js';
import { coachCard, realRide } from '../coach.js';
import { sums, keyOf, periodName, MONTHS } from '../recap.js';

const LATER = 'piega_installa_dopo';          // «Non adesso» sull'invito a installare: vale un mese
const lean = r => Math.max(r.max_lean_left || 0, r.max_lean_right || 0);
const cap = s => s.replace(/^./, m => m.toUpperCase());

export async function viewHome(app) {
  const [got, active, invites, pending, hasCode, garage] = await Promise.all([
    api.myRides().catch(() => null), api.activeSessions().catch(() => []), api.myInvites().catch(() => []), api.myPending(),
    api.hasRecoveryCode().catch(() => true), api.garage().catch(() => null),
  ]);
  const rides = got ? api.withPending(got, pending) : [], real = rides.filter(realRide), pc = isComputer(), now = new Date();
  const known = real.filter(r => !r.pending);          // quelli che il coach può leggere: non ha i giri ancora sul telefono
  const maxL = Math.max(0, ...rides.map(r => r.max_lean_left || 0)), maxR = Math.max(0, ...rides.map(r => r.max_lean_right || 0));
  // un grado alla volta: il massimo di ogni giro vero (ultimi 10) e il confronto dell'ultimo col meglio di prima
  const trend = real.slice(0, 10).map(lean).reverse(), last = trend.length ? trend[trend.length - 1] : 0, before = real.slice(1).map(lean), prev = before.length ? Math.max(...before) : 0;
  const trendTxt = !before.length ? '' : last > prev ? `<b class="rec">Nuovo massimo: +${fmtInt(last - prev)}° sul precedente</b>` : `Ultimo giro <b>${fmtInt(last)}°</b> · il tuo massimo ${fmtInt(prev)}°`;
  const install = !pc && !isStandalone() && Date.now() - (+localStorage.getItem(LATER) || 0) > 30 * 864e5;
  const sec = (title, href, link) => `<h3 class="mh"><span>${title}</span>${href ? `<a href="${href}">${link}</a>` : ''}</h3>`;

  // un'uscita in corso a cui non si è ancora andati: la cosa da fare adesso è unirsi, e «Inizia un giro» diventa quello da soli
  const next = active.find(s => !rides.some(r => r.session_id === s.id));
  const top = [
    next ? `<div class="outing"><span class="pill live">Uscita in corso</span><h2>${esc(next.name)}</h2><p class="muted">${esc(next.groups?.name)} · iniziata ${ago(next.started_at)}</p><div class="row">${pc ? '' : `<a class="btn primary grow" href="#/registra/${next.id}">Unisciti</a>`}<a class="btn grow ${pc ? 'primary' : ''}" href="#/uscita/${next.id}">Guarda dove sono</a></div></div>` : '',
    ...active.filter(s => s !== next).map(s => `<div class="item"><a class="grow plain" href="#/uscita/${s.id}"><span class="pill live">Uscita in corso</span><div class="t">${esc(s.name)}</div><div class="s wrap">${esc(s.groups?.name)} · iniziata ${ago(s.started_at)}</div></a><a class="btn sm" href="#/${pc ? 'uscita' : 'registra'}/${s.id}">${pc ? 'Guarda' : 'Unisciti'}</a></div>`),
    ...invites.map(inviteBox),
    pending.length ? `<p class="banner">${pending.length === 1 ? 'Un giro è' : pending.length + ' giri sono'} sul telefono: ${pending.length === 1 ? 'parte da solo' : 'partono da soli'} appena c'è rete.</p>` : '',
    hasCode ? '' : '<a class="banner" href="#/impostazioni/codice">Crea il tuo <b>codice di recupero</b>: senza, se dimentichi la password non puoi più entrare.</a>',
  ].join('');
  // l'invito a installarla sta sotto la cosa da fare: serve, ma non viene prima del giro
  const app2home = install ? `<div class="banner info invite"><b>Mettila nella schermata Home</b>: si apre a tutto schermo e ${addFromShare ? 'arrivano gli avvisi. Tocca Condividi, poi «Aggiungi alla schermata Home».' : 'parte con un tocco.' + (installer.ready ? '' : ' Dal menu del browser scegli «Installa app».')}<span class="row">${installer.ready ? '<button class="btn sm" id="inst">Installa</button>' : ''}<button class="btn sm ghost" id="later">Non adesso</button></span></div>` : '';

  // ------------------------------------------------------------ i blocchi
  const hero = rides.length ? `<div class="hero paper"><div class="lbl">La tua piega massima</div>
      <div class="two" role="img" aria-label="Piega massima: ${fmtInt(maxL)}° a sinistra, ${fmtInt(maxR)}° a destra"><b class="l">${fmtInt(maxL)}°</b><b class="r">${fmtInt(maxR)}°</b></div>
      <div class="sides" aria-hidden="true"><span>sinistra</span><span>destra</span></div>${leanStrip(maxL, maxR)}</div>`
    : `<div class="hero paper"><div class="lbl">Ciao ${esc(me.profile?.display_name || '')}</div><div class="big">${got ? 'Pronto?' : 'Senza rete'}</div>
      <p>${got ? 'Fissa il telefono al manubrio e registra il primo giro: piega, forze G e ogni curva, misurate.' : 'Non riesco a leggere i tuoi giri. Puoi registrare lo stesso: il giro si carica quando torna la rete.'}</p></div>`;
  const start = pc ? '<p class="note">Si registra dal telefono, coi suoi sensori. <a href="#/registra">Come si fa</a></p>' : `<a class="btn go${next ? '' : ' primary'}" href="#/registra"><span>${next ? 'Inizia un giro da solo' : 'Inizia un giro'}</span>${I.go}</a>`;
  // due o tre barre non dicono niente: finché i giri sono pochi basta la frase
  const trendBox = trend.length >= 2 ? `<div class="trend">${trend.length > 3 ? `<p>Massimo di ogni giro, ultimi ${trend.length}</p>${leanTrend(trend)}` : ''}<p>${trendTxt}</p></div>` : '';
  // il mese in corso, o l'ultimo in cui si è andati: chilometri, piega tipica, voto, e com'era il mese prima
  const monthBox = () => {
    if (!rides.length) return '';
    const months = [...new Set(rides.map(r => keyOf(r.started_at, true)))], k = months[0], of = x => sums(rides.filter(r => keyOf(r.started_at, true) === x)), m = of(k), w = months[1] && of(months[1]);
    const n = v => fmtInt(v) + '°', was = w ? [fmtInt(w.m / 1000) + ' km', w.typ != null ? n(w.typ) : '', w.score != null ? fmt1(w.score) : ''].filter(Boolean).join(', ') : '';
    const wrap = now.getMonth() === 11 && now.getDate() >= 15 ? now.getFullYear() : now.getMonth() === 0 ? now.getFullYear() - 1 : 0, y = wrap && sums(rides.filter(r => keyOf(r.started_at) === String(wrap)));
    return sec(cap(periodName(k).replace(' ' + now.getFullYear(), '')), '#/giri/riepilogo/' + k, 'Riepilogo') + `<div class="stats three">
      <div class="stat"><b>${fmtInt(m.m / 1000)}<small>km</small></b><span>In ${m.n === 1 ? 'un giro' : m.n + ' giri'}</span></div>
      <div class="stat"><b>${m.typ != null ? n(m.typ) : '–'}</b><span>Piega tipica</span></div><div class="stat"><b>${m.score != null ? fmt1(m.score) : '–'}</b><span>Voto di guida</span></div></div>
      ${was ? `<p class="small muted">${cap(MONTHS[+months[1].slice(5) - 1])}: ${was}.</p>` : ''}
      ${y && y.n >= 3 ? `<a class="item" href="#/giri/riepilogo/${wrap}"><div class="grow"><div class="t">Il tuo ${wrap} in moto</div><div class="s wrap">${fmtInt(y.m / 1000)} km in ${y.n} giri, con l'immagine da mandare agli amici</div></div>${I.next}</a>` : ''}`;
  };
  const due = dueServices(garage || []), svc = b => { const x = due.find(d => d.bike.id === b.id); return x ? `<span class="${x.st.level === 'late' ? 'late' : ''}">${esc(x.s.name)}: ${x.st.txt.join(', ')}</span>` : b.services.length ? 'Nessuna scadenza vicina' : ''; };
  const bikesBox = garage?.length ? sec('Garage', '#/garage', 'Apri') + `<div class="list one">${garage.map(b => `<a class="item" href="#/garage"><span class="bk">${bikeIcon(b, { w: 72 })}</span><div class="grow"><div class="t">${esc(b.name)}</div><div class="s">${svc(b)}</div></div><div class="k"><b>${fmtInt(b.km)}</b><span>km</span></div></a>`).join('')}</div>` : '';
  // chi comincia: tre cose da fare anche prima del primo giro; spariscono quando sono fatte
  const todo = [
    garage && !garage.length ? ['#/garage', 'Aggiungi la tua moto', 'Chilometri che crescono da soli, scadenze, e nel replay 3D vedi lei'] : null,
    !rides.length ? ['#/esplora', 'Trova una strada bella', 'Le più curvose vicino a te, o un giro ad anello già pronto'] : null,
    !rides.length ? ['#/gruppi', 'Esci in gruppo', 'Vi vedete sulla mappa, vi parlate nel casco, vi avvisa se uno cade'] : null,
  ].filter(Boolean);

  app.innerHTML = `<div class="page home">
    <div class="top"><div class="brand">${LOGO}<h1>Piega</h1></div>${rides.length ? `<span class="small muted">${rides.length} ${rides.length === 1 ? 'giro' : 'giri'} · ${fmtKm(rides.reduce((s, r) => s + r.distance_m, 0))} km</span>` : ''}<a class="btn icon ghost" href="#/impostazioni" aria-label="Impostazioni">${I.gear}</a></div>
    ${top ? `<div class="notes">${top}</div>` : ''}
    <div class="hgrid"><div>${hero}${start}${trendBox}${app2home}${monthBox()}</div>
    <div>${rides.length ? sec('Ultimi giri', '#/giri', 'Tutti') + `<div class="list one">${rides.slice(0, 3).map(r => rideItem(r)).join('')}</div>` : ''}
    ${todo.length ? `<h3>${rides.length ? 'Da fare' : 'Intanto'}</h3><div class="list one">${todo.map(([h, t, s]) => `<a class="item" href="${h}"><div class="grow"><div class="t">${t}</div><div class="s wrap">${s}</div></div>${I.next}</a>`).join('')}</div>` : ''}
    <div id="tryRoad"></div>${bikesBox}
    ${known.length >= 3 ? '<div id="aiHome"></div>' : rides.length ? `<h3>Il tuo coach</h3><p class="note first">Legge l'andamento dei tuoi giri e dice che cosa allenare. Arriva dopo 3 giri veri, oltre 1 km: ${known.length ? `ne hai ${known.length}` : 'per ora nessuno'}.</p>` : ''}</div></div>
  </div>${nav('home')}`;
  countUp(app);
  if (known.length >= 3) coachCard($('#aiHome'), {
    kind: 'history', title: 'Il tuo coach', compact: true,
    intro: `Legge l'andamento dei tuoi ${known.length} giri: come cresci, cosa ti limita, cosa allenare.`,
    stale: a => a.rides_count !== known.length || +new Date(a.last_ride_at) !== +new Date(known[0].started_at),
    body: () => ({ tipo: 'history' }),
  });
  if ($('#later')) $('#later').onclick = () => { localStorage.setItem(LATER, Date.now()); $('#later').closest('.banner').remove(); };
  if ($('#inst')) $('#inst').onclick = async () => { if (await installer.ask()) $('#inst')?.closest('.banner').remove(); };
  answerInvites();
  let dead = false; if (rides.length) afterPaint(() => { if (!dead) tryRoad($('#tryRoad'), rides, () => dead).catch(() => {}); });
  return () => { dead = true; };
}

// Una strada bella mai fatta, la migliore a portata di mano. Da novembre a marzo niente passi alti (neve, chiusure).
async function tryRoad(box, rides, dead) {
  const [{ loadRoads, near, roadLines }, X] = await Promise.all([import('../roads.js'), import('./explore.js')]);
  const at = X.homeBase(rides); if (!at) return;
  const [{ list }, my] = await Promise.all([loadRoads(), api.myRoads().catch(() => ({}))]), m = new Date().getMonth(), top = m >= 10 || m <= 2 ? 900 : 9999;
  const x = near(list, at.lat, at.lon, 60).filter(q => !my[q.r.id] && q.r.hi < top).sort((a, b) => (b.r.pts - b.d * 0.6) - (a.r.pts - a.d * 0.6))[0]; if (!x || dead() || !box.isConnected) return;
  await roadLines([x.r]); if (dead() || !box.isConnected) return;
  box.innerHTML = `<h3 class="mh"><span>Una strada da provare</span><a href="#/esplora">Altre vicine</a></h3><div class="list one">${X.roadItem(x.r, { d: x.d })}</div>`; X.fillInfo(box, [x.r.id]);
}
