// Impostazioni: una riga per cosa, col suo valore di adesso; il resto si apre in un pannello.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, sheet, confirmBox, promptBox, pwField, shareFile, fmtDur, fmtDate, I, isStandalone, addFromShare, setRow, isComputer } from '../ui.js';
import { listDiag, deleteDiag, diagBlob, diagName, blobToBase64Parts } from '../diag.js';
import { idb } from '../idb.js';
import { nav, topbar, refresh } from '../app.js';
import { crashAlarm } from './record.js';
import { showRecoveryCode, dataNotes } from './misc.js';
import { loadCalibration, saveCalibration, signsUsable, resetGyroOrder } from '../recorder.js';
import { BASEMAP } from '../map.js';

const when = t => new Date(t).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
const mb = b => { const v = (b || 0) / 1048576 * 0.4; return (v < 0.05 ? 'meno di 0,1' : v.toLocaleString('it-IT', { maximumFractionDigits: 1 })) + ' MB'; };
// registrazione in corso (per non inviare a metà quella del giro che si sta registrando)
const recording = () => idb.getMeta('rec').catch(() => null);

export async function viewSettings(app, { params: [open] }) {
  const [diags, ps, hasCode, admin, bikes] = await Promise.all([listDiag(me.id), api.pushState().catch(() => 'unsupported'), api.hasRecoveryCode().catch(() => true), api.isAdmin().catch(() => false), api.garage().catch(() => [])]);
  const cal = loadCalibration(), pc = isComputer();
  app.innerHTML = `<div class="page narrow">${topbar('Impostazioni', '#/')}
    <h3>Chi sei</h3><div class="setl">
      ${setRow('name', 'Nome visibile', `<b>${esc(me.profile?.display_name)}</b>`, { note: 'Quello che vedono gli altri' })}
      <div class="setr static"><span class="n">Nome utente</span><span class="v">@${esc(me.profile?.username)}</span></div>
      ${setRow('pw', 'Password', 'Cambia')}
      ${setRow('code', 'Codice di recupero', hasCode ? 'Ce l\'hai' : '<b class="late">Manca</b>', { note: 'Per rientrare se dimentichi la password' })}</div>
    <h3>Questo ${pc ? 'computer' : 'telefono'}</h3><div class="setl">
      ${ps === 'unsupported' || ps === 'denied' ? setRow('push', 'Avvisi', ps === 'denied' ? 'Bloccati' : 'Non arrivano qui', { note: 'Inviti, uscite, allarmi di caduta dei compagni' }) : setRow('push', 'Avvisi', ps === 'on', { note: 'Inviti, uscite, allarmi di caduta dei compagni' })}
      ${pc ? '' : setRow('cal', 'Sensori', cal ? `Calibrati ${fmtDate(cal.at, false).toLowerCase()}` : 'Si calibrano in marcia') + setRow('alarm', 'Allarme caduta', 'Prova')}
      ${pc && !diags.length ? '' : setRow('diag', 'Registrazioni diagnostiche', diags.length ? `${diags.length}, ${mb(diags.reduce((s, d) => s + (d.bytes || 0), 0))}` : 'Nessuna')}</div>
    <h3>Le tue cose</h3><div class="setl">
      <a class="setr" href="#/garage"><span class="n">Garage</span><span class="v">${bikes.length ? esc(bikes.map(b => b.name).join(', ')) : 'Aggiungi la moto'}</span></a>
      ${setRow('data', 'I tuoi dati', 'Chi li vede, scarica, elimina')}
      ${admin ? '<a class="setr" href="#/admin"><span class="n">Backoffice</span><span class="v">Utenti, giri, diagnostica</span></a>' : ''}</div>
    <button class="btn danger block" id="out" style="margin-top:26px">Esci dall'account</button>
    <p class="small muted" style="margin-top:20px">Piega. Mappe © ${BASEMAP.credit.replace(', ', ', © ')}. Strade: OpenFreeMap © OpenMapTiles. Meteo: Open-Meteo.</p>
  </div>${nav('settings')}`;

  const PANEL = {
    async name() { const v = await promptBox('Nome visibile', { value: me.profile?.display_name || '' }); if (!v) return; await api.updateProfile(v.slice(0, 40)); toast('Nome salvato'); refresh(); },
    async pw() {
      const p = await promptBox('Nuova password (almeno 6 caratteri)', { type: 'password' });
      if (!p) return; if (p.length < 6) return toast('Almeno 6 caratteri.');
      await api.changePassword(p); toast('Password cambiata');
    },
    code() {
      sheet(`<h2>Codice di recupero</h2><p>${hasCode ? 'Hai un codice: con quello imposti una nuova password se la dimentichi. Se l\'hai perso generane un altro, il vecchio smette di funzionare.' : 'Non c\'è un\'email a cui scriverti: senza codice, se dimentichi la password non puoi più entrare.'}</p>
        <div class="stack"><button class="btn ${hasCode ? '' : 'primary'}" id="gen">${hasCode ? 'Genera un nuovo codice' : 'Crea il codice'}</button><button class="btn ghost" data-close>Chiudi</button></div>`, (el, close) => {
        el.querySelector('#gen').onclick = async () => { close(); try { await showRecoveryCode(await api.createRecoveryCode()); refresh(); } catch (e) { toast(api.errText(e)); } };
      });
    },
    push() {
      sheet(`<h2>Avvisi</h2><p>${ps === 'denied' ? 'Li hai bloccati per questo sito: riattivali dalle impostazioni del browser, alla voce Notifiche.' : addFromShare && !isStandalone() ? 'Qui arrivano solo dopo aver aggiunto Piega alla schermata Home: tocca Condividi, poi «Aggiungi alla schermata Home», e aprila da lì.' : 'Questo browser non riceve gli avvisi quando l\'app è chiusa.'}</p><button class="btn primary block" data-close>Ho capito</button>`);
    },
    cal() {
      sheet(`<h2>Sensori</h2><p>${cal ? `Calibrati il ${when(cal.at)}. ${signsUsable(cal) ? 'Destra e sinistra sono già imparate.' : 'Destra e sinistra si imparano da sole nei primi minuti di guida.'}` : 'Non serve fare niente: Piega si calibra da sola nei primi rettilinei. Se vuoi farlo prima, è in «Nuovo giro», alla riga Sensori.'}</p>
        <div class="stack">${cal ? '<button class="btn" id="zero">Azzera l\'orientamento imparato</button><p class="small muted" style="margin:0">Serve se cambi telefono o supporto e destra e sinistra risultano invertite.</p>' : ''}<button class="btn primary" data-close>Chiudi</button></div>`, (el, close) => {
        const z = el.querySelector('#zero');
        if (z) z.onclick = () => { const c = loadCalibration(); c.signs = null; c.steer = null; saveCalibration(c); resetGyroOrder(); close(); toast('Orientamento azzerato'); refresh(); };
      });
    },
    alarm: () => crashAlarm({ test: true }),
    diag: diagSheet, data: dataSheet,
  };
  $$('.setr[data-k]').forEach(b => b.onclick = async () => { try { await PANEL[b.dataset.k](); } catch (e) { toast(api.errText(e)); } });
  const sw = $('[data-sw=push]');
  if (sw) sw.onchange = async () => {
    sw.disabled = true;
    try { if (sw.checked) { await api.subscribePush(); toast('Avvisi accesi'); } else { await api.unsubscribePush(); toast('Avvisi spenti'); } } catch (e) { toast(api.errText(e)); }
    refresh();
  };
  $('#out').onclick = async () => { if (await confirmBox('Uscire dall\'account su questo dispositivo?', 'Esci')) { await api.signOut(); go('#/accedi'); } };
  if (open === 'codice' && !hasCode) { history.replaceState(null, '', '#/impostazioni'); PANEL.code(); }
}

// Che cosa c'è di mio, chi lo vede, portarselo via, cancellarsi.
function dataSheet() {
  sheet(`<h2>I tuoi dati</h2>${dataNotes()}<div class="stack" style="margin-top:16px"><button class="btn" id="exp">Scarica giri e moto</button><button class="btn danger" id="del">Elimina l'account</button><button class="btn primary" data-close>Chiudi</button></div>`, (el, close) => {
    const ex = el.querySelector('#exp');
    ex.onclick = async () => {
      ex.disabled = true;
      try { await shareFile(await api.exportMine(k => { ex.textContent = `Preparo… ${Math.round(k * 100)}%`; }), `piega-${me.profile.username}.json`); } catch (e) { toast(api.errText(e)); }
      ex.disabled = false; ex.textContent = 'Scarica giri e moto';
    };
    el.querySelector('#del').onclick = () => { close(); deleteSheet(); };
  });
}
function deleteSheet() {
  sheet(`<form id="xf" class="stack"><h2>Elimina l'account</h2>
    <p style="margin:0">Se ne vanno tutti i tuoi giri, le foto, le moto e le scadenze. <b>Non si recupera</b>, nemmeno chiedendolo. I gruppi che hai creato passano a chi c'è da più tempo.</p>
    ${pwField('xp', 'La tua password')}<p class="err small" id="xe" role="alert" style="margin:0"></p>
    <div class="row"><button type="button" class="btn grow" data-close>Annulla</button><button class="btn danger grow" id="xok">Elimina tutto</button></div></form>`, (el, close) => {
    el.querySelector('#xf').onsubmit = async e => {
      e.preventDefault(); const b = el.querySelector('#xok'), err = el.querySelector('#xe'); b.disabled = true; b.textContent = 'Elimino…'; err.textContent = '';
      try { await api.deleteAccount(el.querySelector('#xp').value); close(); go('#/accedi'); toast('Account eliminato.', 4000); }
      catch (x) { err.textContent = /Invalid login/.test(x?.message) ? 'Password sbagliata.' : api.errText(x); b.disabled = false; b.textContent = 'Elimina tutto'; }
    };
  }, { modal: true });
}

// Dati grezzi dei sensori salvati sul telefono: si mandano per rifare i conti di un giro, o si tolgono.
async function diagSheet() {
  const rec = await recording();
  sheet('', async (el, close) => {
    const draw = async () => {
      const L = await listDiag(me.id);
      el.innerHTML = `<h2>Registrazioni diagnostiche</h2><p class="small muted">I dati grezzi di sensori e GPS degli ultimi giri, tenuti sul telefono. Inviandoli, un giro si può ricalcolare e la misura di piega e cadute migliora. Meglio col Wi-Fi: circa 6 MB per ora.</p>
        ${L.length ? `<div class="list one">${L.map(d => `<div class="item" data-diag="${esc(d.id)}"><div class="grow"><div class="t">${esc(d.title || 'Giro non salvato')}</div><div class="s wrap">${when(d.startedAt)} · ${fmtDur((d.durationMs || 0) / 1000)} · ${mb(d.bytes)}${d.uploadedAt ? ' · <b style="color:var(--ok)">inviata</b>' : ''}</div></div>
          ${rec?.active && d.rideT0 === rec.t0 && !d.ended ? '<span class="pill live">In corso</span>' : `<div class="row" style="flex-wrap:nowrap;gap:6px"><button class="btn sm ${d.uploadedAt ? '' : 'primary'}" data-dup>${d.uploadedAt ? 'Reinvia' : 'Invia'}</button><button class="btn sm icon" data-dfile aria-label="Salva il file">${I.share}</button><button class="btn sm icon danger" data-ddel aria-label="Elimina">${I.trash}</button></div>`}</div>`).join('')}</div>`
        : '<p>Nessuna, per ora. Si accendono in «Nuovo giro», alla riga Sensori.</p>'}
        <button class="btn block" data-close style="margin-top:14px">Chiudi</button>`;
      el.querySelectorAll('[data-diag]').forEach(row => {
        const id = row.dataset.diag, d = L.find(x => x.id === id), q = s => row.querySelector(s), up = q('[data-dup]'), fl = q('[data-dfile]'), del = q('[data-ddel]');
        if (up) up.onclick = async () => {
          up.disabled = true; up.textContent = 'Preparo…';
          try {
            const { blob, gz } = await diagBlob(id), parts = await blobToBase64Parts(blob);
            await api.uploadDiag(d, parts, { gz, bytes: blob.size }, f => { up.textContent = Math.round(f * 100) + '%'; });
            await idb.putDiagMeta({ ...d, uploadedAt: Date.now() }); toast('Dati inviati. Grazie.'); draw();
          } catch (e) { toast(api.errText(e)); up.disabled = false; up.textContent = 'Riprova'; }
        };
        if (fl) fl.onclick = async () => { fl.disabled = true; try { const { blob, gz, meta } = await diagBlob(id); await shareFile(blob, diagName(meta, gz)); } catch (e) { toast(api.errText(e)); } fl.disabled = false; };
        if (del) del.onclick = async () => { if (await confirmBox('Eliminare questa registrazione diagnostica dal telefono?', 'Elimina', true)) { await deleteDiag(id); draw(); } };
      });
    };
    await draw();
  }, { onClose: () => refresh() });
}
