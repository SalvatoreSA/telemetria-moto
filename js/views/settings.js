// Impostazioni: una riga per cosa, col suo valore di adesso; il resto si apre in un pannello.
import * as api from '../api.js';
import { me } from '../api.js';
import { $, $$, esc, go, toast, sheet, pickSheet, confirmBox, promptBox, pwField, shareFile, fmtDur, fmtDate, I, isStandalone, addFromShare, setRow, linkRow, isComputer, fmtUp, fmtDay } from '../ui.js';
import { listDiag, deleteDiag, diagBlob, diagName, blobToBase64Parts } from '../diag.js';
import { idb } from '../idb.js';
import { nav, topbar, refresh } from '../app.js';
import { crashAlarm } from './record.js';
import { showRecoveryCode, dataNotes } from './misc.js';
import { loadCalibration, saveCalibration, signsUsable, resetGyroOrder } from '../recorder.js';
import { BASEMAP } from '../map.js';
import { THEMES, themeChoice, setTheme } from '../theme.js';
import { $t, LOCALE, LANGS, LANG, langChoice, setLang } from '../i18n.js';

const when = t => new Date(t).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' });
const mb = b => { const v = (b || 0) / 1048576 * 0.4; return (v < 0.05 ? $t('meno di 0,1') : fmtUp(v, 1)) + ' MB'; };
// registrazione in corso (per non inviare a metà quella del giro che si sta registrando)
const recording = () => idb.getMeta('rec').catch(() => null);

export async function viewSettings(app, { params: [open] }) {
  const [diags, ps, hasCode, admin, bikes] = await Promise.all([listDiag(me.id), api.pushState().catch(() => 'unsupported'), api.soon(api.hasRecoveryCode(), true), api.soon(api.isAdmin(), false), api.soon(api.garage(), [])]);
  const cal = loadCalibration(), pc = isComputer();
  app.innerHTML = `<div class="page narrow">${topbar($t('Impostazioni'), '#/')}
    <h3>${$t('Chi sei')}</h3><div class="setl">
      ${setRow('name', $t('Nome visibile'), `<b>${esc(me.profile?.display_name)}</b>`, { note: $t('Quello che vedono gli altri') })}
      <div class="setr static"><span class="n">${$t('Nome utente')}</span><span class="v">@${esc(me.profile?.username)}</span></div>
      ${setRow('pw', $t('Password'), $t('Cambia'))}
      ${setRow('code', $t('Codice di recupero'), hasCode ? $t('Ce l\'hai') : `<b class="late">${$t('Manca')}</b>`, { note: $t('Per rientrare se dimentichi la password') })}</div>
    <h3>${pc ? $t('Questo computer') : $t('Questo telefono')}</h3><div class="setl">
      ${setRow('look', $t('Aspetto'), THEMES.find(([k]) => k === themeChoice())?.[1] || THEMES[0][1])}
      ${setRow('lang', $t('Lingua'), LANGS.find(([k]) => k === LANG)[1])}
      ${ps === 'unsupported' || ps === 'denied' ? setRow('push', $t('Avvisi'), ps === 'denied' ? $t('Bloccati') : $t('Non arrivano qui'), { note: $t('Inviti, uscite, allarmi di caduta dei compagni') }) : setRow('push', $t('Avvisi'), ps === 'on', { note: $t('Inviti, uscite, allarmi di caduta dei compagni') })}
      ${pc ? '' : setRow('cal', $t('Sensori'), cal ? $t`Calibrati ${fmtDay(cal.at)}` : $t('Si calibrano in marcia')) + setRow('alarm', $t('Allarme caduta'), $t('Prova'))}
      ${pc && !diags.length ? '' : setRow('diag', $t('Registrazioni diagnostiche'), diags.length ? `${diags.length}, ${mb(diags.reduce((s, d) => s + (d.bytes || 0), 0))}` : $t('Nessuna'))}</div>
    <h3>${$t('Le tue cose')}</h3><div class="setl">
      ${linkRow('#/garage', $t('Garage'), bikes.length ? esc(bikes.map(b => b.name).join(', ')) : $t('Aggiungi la moto'))}
      ${setRow('data', $t('I tuoi dati'), $t('Chi li vede, scarica, elimina'))}
      ${admin ? linkRow('#/admin', $t('Backoffice'), $t('Utenti, giri, diagnostica')) : ''}</div>
    <button class="btn block" id="out">${$t`Esci dall'account`}</button>
    <p class="note small">${$t`Piega. Mappe © ${BASEMAP.credit.replace(', ', ', © ')}. Strade: OpenFreeMap © OpenMapTiles. Meteo: Open-Meteo.`}</p>
  </div>${nav('settings')}`;

  const PANEL = {
    async name() { const v = await promptBox($t('Nome visibile'), { value: me.profile?.display_name || '' }); if (!v) return; await api.updateProfile(v.slice(0, 40)); toast($t('Nome salvato')); refresh(); },
    async pw() {
      const p = await promptBox($t('Nuova password'), { type: 'password' });
      if (!p) return; if (p.length < 6) return toast($t('Almeno 6 caratteri.'));
      await api.changePassword(p); toast($t('Password cambiata'));
    },
    look: () => pickSheet($t('Aspetto'), $t('Il cruscotto è nero sempre: di notte non abbaglia.'), THEMES.map(([k, t]) => ({ k, t, on: k === themeChoice() })), (o, close) => { close(); setTheme(o.k); refresh(); }),
    // cambiando lingua l'app si riapre: così è tradotta anche ciò che è già in memoria
    lang: () => pickSheet($t('Lingua'), '', [['', pc ? $t('Come il computer') : $t('Come il telefono')], ...LANGS].map(([k, t]) => ({ k, t, on: k === langChoice() })), async (o, close) => { close(); setLang(o.k); }),
    code() {
      sheet(`<h2>${$t('Codice di recupero')}</h2><p>${hasCode ? $t('Hai un codice: con quello imposti una nuova password se la dimentichi. Se l\'hai perso generane un altro, il vecchio smette di funzionare.') : $t('Non c\'è un\'email a cui scriverti: senza codice, se dimentichi la password non puoi più entrare.')}</p>
        <button class="btn block ${hasCode ? '' : 'primary'}" id="gen">${hasCode ? $t('Genera un nuovo codice') : $t('Crea il codice')}</button>`, (el, close) => {
        el.querySelector('#gen').onclick = async () => { close(); try { await showRecoveryCode(await api.createRecoveryCode()); refresh(); } catch (e) { toast(api.errText(e)); } };
      });
    },
    push() {
      sheet(`<h2>${$t('Avvisi')}</h2><p>${ps === 'denied' ? $t('Li hai bloccati per questo sito: riattivali dalle impostazioni del browser, alla voce Notifiche.') : addFromShare && !isStandalone() ? $t('Qui arrivano solo dopo aver aggiunto Piega alla schermata Home: tocca Condividi, poi «Aggiungi alla schermata Home», e aprila da lì.') : $t('Questo browser non riceve gli avvisi quando l\'app è chiusa.')}</p>`);
    },
    cal() {
      sheet(`<h2>${$t('Sensori')}</h2><p>${cal ? `${$t`Calibrati il ${when(cal.at)}.`} ${signsUsable(cal) ? $t('Destra e sinistra sono già imparate.') : $t('Destra e sinistra si imparano da sole nei primi minuti di guida.')}` : $t('Non serve fare niente: Piega si calibra da sola nei primi rettilinei. Se vuoi farlo prima, è in «Nuovo giro», alla riga Sensori.')}</p>
        ${cal ? `<button class="btn block" id="zero">${$t`Azzera l'orientamento imparato`}</button><p class="small muted">${$t('Serve se cambi telefono o supporto e destra e sinistra risultano invertite.')}</p>` : ''}`, (el, close) => {
        const z = el.querySelector('#zero');
        if (z) z.onclick = () => { const c = loadCalibration(); c.signs = null; c.steer = null; saveCalibration(c); resetGyroOrder(); close(); toast($t('Orientamento azzerato')); refresh(); };
      });
    },
    alarm: () => crashAlarm({ test: true }),
    diag: diagSheet, data: dataSheet,
  };
  $$('.setr[data-k]').forEach(b => b.onclick = async () => { try { await PANEL[b.dataset.k](); } catch (e) { toast(api.errText(e)); } });
  const sw = $('[data-sw=push]');
  if (sw) sw.onchange = async () => {
    sw.disabled = true;
    try { if (sw.checked) { await api.subscribePush(); toast($t('Avvisi accesi')); } else { await api.unsubscribePush(); toast($t('Avvisi spenti')); } } catch (e) { toast(api.errText(e)); }
    refresh();
  };
  $('#out').onclick = async () => { if (await confirmBox($t('Uscire dall\'account su questo dispositivo?'), $t('Esci'))) { await api.signOut(); go('#/accedi', { replace: true }); } };
  if (open === 'codice' && !hasCode) { history.replaceState(history.state, '', '#/impostazioni'); PANEL.code(); }
}

// Che cosa c'è di mio, chi lo vede, portarselo via, cancellarsi.
function dataSheet() {
  sheet(`<h2>${$t('I tuoi dati')}</h2>${dataNotes()}<div class="stack"><button class="btn" id="exp">${$t('Scarica giri e moto')}</button><button class="btn danger" id="del">${$t`Elimina l'account`}</button></div>`, (el, close) => {
    const ex = el.querySelector('#exp');
    ex.onclick = async () => {
      ex.disabled = true;
      try { await shareFile(await api.exportMine(k => { ex.textContent = $t`Preparo… ${Math.round(k * 100)}%`; }), `piega-${me.profile.username}.json`); } catch (e) { toast(api.errText(e)); }
      ex.disabled = false; ex.textContent = $t('Scarica giri e moto');
    };
    el.querySelector('#del').onclick = () => { close(); deleteSheet(); };
  });
}
function deleteSheet() {
  sheet(`<form id="xf" class="stack"><h2>${$t`Elimina l'account`}</h2>
    <p>${$t`Se ne vanno tutti i tuoi giri, le foto, le moto e le scadenze. <b>Non si recupera</b>, nemmeno chiedendolo. I gruppi che hai creato passano a chi c'è da più tempo.`}</p>
    ${pwField('xp', $t('La tua password'))}<p class="err small" id="xe" role="alert"></p>
    <div class="row end"><button type="button" class="btn grow" data-close>${$t('Annulla')}</button><button class="btn danger grow" id="xok">${$t('Elimina tutto')}</button></div></form>`, (el, close) => {
    el.querySelector('#xf').onsubmit = async e => {
      e.preventDefault(); const b = el.querySelector('#xok'), err = el.querySelector('#xe'); b.disabled = true; b.textContent = $t('Elimino…'); err.textContent = '';
      try { await api.deleteAccount(el.querySelector('#xp').value); close(); go('#/accedi', { replace: true }); toast($t('Account eliminato.'), 4000); }
      catch (x) { err.textContent = /Invalid login/.test(x?.message) ? $t('Password sbagliata.') : api.errText(x); b.disabled = false; b.textContent = $t('Elimina tutto'); }
    };
  }, { modal: true });
}

// Dati grezzi dei sensori salvati sul telefono: si mandano per rifare i conti di un giro, o si tolgono.
async function diagSheet() {
  const rec = await recording();
  sheet('', async (el, close) => {
    const draw = async () => {
      const L = await listDiag(me.id);
      el.innerHTML = `<h2>${$t('Registrazioni diagnostiche')}</h2><p class="muted">${$t('I dati grezzi di sensori e GPS degli ultimi giri, tenuti sul telefono. Inviandoli, un giro si può ricalcolare e la misura di piega e cadute migliora. Meglio col Wi-Fi: circa 6 MB per ora.')}</p>
        ${L.length ? `<div class="list one">${L.map(d => `<div class="item" data-diag="${esc(d.id)}"><div class="grow"><div class="t">${esc(d.title || $t('Giro non salvato'))}</div><div class="s wrap">${when(d.startedAt)} · ${fmtDur((d.durationMs || 0) / 1000)} · ${mb(d.bytes)}${d.uploadedAt ? ` · <b class="good">${$t('inviata')}</b>` : ''}</div></div>
          ${rec?.active && d.rideT0 === rec.t0 && !d.ended ? `<span class="pill live">${$t('In corso')}</span>` : `<div class="tools"><button class="btn sm ${d.uploadedAt ? '' : 'primary'}" data-dup>${d.uploadedAt ? $t('Reinvia') : $t('Invia')}</button><button class="btn sm icon" data-dfile aria-label="${$t('Salva il file')}">${I.share}</button><button class="btn sm icon danger" data-ddel aria-label="${$t('Elimina')}">${I.trash}</button></div>`}</div>`).join('')}</div>`
        : `<p>${$t('Nessuna, per ora. Si accendono in «Nuovo giro», alla riga Sensori.')}</p>`}`;
      el.querySelectorAll('[data-diag]').forEach(row => {
        const id = row.dataset.diag, d = L.find(x => x.id === id), q = s => row.querySelector(s), up = q('[data-dup]'), fl = q('[data-dfile]'), del = q('[data-ddel]');
        if (up) up.onclick = async () => {
          up.disabled = true; up.textContent = $t('Preparo…');
          try {
            const { blob, gz } = await diagBlob(id), parts = await blobToBase64Parts(blob);
            await api.uploadDiag(d, parts, { gz, bytes: blob.size }, f => { up.textContent = Math.round(f * 100) + '%'; });
            await idb.putDiagMeta({ ...d, uploadedAt: Date.now() }); toast($t('Dati inviati. Grazie.')); draw();
          } catch (e) { toast(api.errText(e)); up.disabled = false; up.textContent = $t('Riprova'); }
        };
        if (fl) fl.onclick = async () => { fl.disabled = true; try { const { blob, gz, meta } = await diagBlob(id); await shareFile(blob, diagName(meta, gz)); } catch (e) { toast(api.errText(e)); } fl.disabled = false; };
        if (del) del.onclick = async () => { if (await confirmBox($t('Eliminare questa registrazione diagnostica dal telefono?'), $t('Elimina'), true)) { await deleteDiag(id); draw(); } };
      });
    };
    await draw();
  }, { onClose: () => refresh() });
}
