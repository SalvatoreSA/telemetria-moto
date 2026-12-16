// Backoffice di amministrazione (#/admin): numeri d'insieme, utenti, giri, diagnostica, allarmi.
// Visibile solo a chi è in public.admins; le funzioni del database controllano di nuovo.
import * as api from '../api.js';
import { $, $$, esc, toast, shareFile, fmtKm, fmtInt, fmt1, fmtDur, fmtDate, ago } from '../ui.js';
import { nav, topbar } from '../app.js';

const TABS = [['overview', 'Panoramica'], ['users', 'Utenti'], ['rides', 'Giri'], ['diag', 'Diagnostica'], ['alerts', 'Allarmi']];
let tab = 'overview';
const mb = b => (b / 1048576).toLocaleString('it-IT', { maximumFractionDigits: b < 10485760 ? 1 : 0 }) + ' MB';
const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;

export async function viewAdmin(app) {
  const ok = await api.isAdmin().catch(() => false);
  if (!ok) {
    app.innerHTML = `<div class="page">${topbar('Admin', '#/')}<p class="empty">Questa pagina è riservata agli amministratori.</p></div>${nav('settings')}`;
    return;
  }
  app.innerHTML = `<div class="page wide">${topbar('Admin', '#/impostazioni')}
    <div class="seg" id="atabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" data-t="${k}" class="${k === tab ? 'on' : ''}" aria-selected="${k === tab}">${l}</button>`).join('')}</div>
    <div id="abody" style="margin-top:12px"><p class="empty">Carico…</p></div>
  </div>${nav('settings')}`;
  let seq = 0;
  const show = async () => {
    const my = ++seq, el = $('#abody');
    try {
      const html = await PANES[tab](el);
      if (my !== seq || !el.isConnected) return;
      if (html != null) el.innerHTML = html;
      BIND[tab]?.(el);
    } catch (e) { if (my === seq) el.innerHTML = `<p class="err">${esc(api.errText(e))}</p>`; }
  };
  $$('#atabs button').forEach(b => b.onclick = () => {
    tab = b.dataset.t;
    $$('#atabs button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    show();
  });
  await show();
}

function bars(days, key, color, unit) {
  const max = Math.max(1, ...days.map(d => d[key])), f = key === 'km' ? fmt1 : fmtInt;
  return `<div class="bars" role="img" aria-label="${esc(key)} negli ultimi 30 giorni">${days.map(d =>
    `<i style="height:${Math.max(2, d[key] / max * 100)}%;background:${color}" title="${new Date(d.d).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}: ${f(d[key])}${unit}"></i>`).join('')}</div>
    <div class="row small muted" style="justify-content:space-between"><span>30 giorni fa</span><span>max ${f(max)}${unit}</span><span>oggi</span></div>`;
}

const PANES = {
  async overview() {
    const o = await api.adminOverview();
    return `<div class="stats">
        ${stat(fmtInt(o.users), `utenti · +${o.users_7d} in 7 g`)}
        ${stat(fmtInt(o.active_7d), 'entrati negli ultimi 7 g')}
        ${stat(fmtInt(o.rides), `giri · +${o.rides_7d} in 7 g`)}
        ${stat(fmtInt(o.km) + '<small>km</small>', `${fmt1(o.hours)} h in movimento`)}
        ${stat(fmtInt(o.groups), `gruppi · ${o.sessions_active} uscite aperte`)}
        ${stat(fmtInt(o.live_now), 'in diretta ora')}
        ${stat(fmtInt(o.public_rides), 'giri pubblici')}
        ${stat(fmtInt(o.alerts_30d), 'allarmi in 30 g')}
        ${stat(fmtInt(o.push_subs), 'iscrizioni push')}
      </div>
      <div class="agrid">
        <div><h3>Giri al giorno</h3><div class="card">${bars(o.days, 'rides', 'var(--accent)', '')}</div></div>
        <div><h3>Km al giorno</h3><div class="card">${bars(o.days, 'km', 'var(--g)', ' km')}</div></div>
        <div><h3>Nuovi utenti</h3><div class="card">${bars(o.days, 'users', 'var(--left)', '')}</div></div>
        <div><h3>Spazio</h3><div class="card"><p style="margin-top:0">Database: <b>${mb(o.db_bytes)}</b> su 500 MB del piano gratuito · diagnostica ${o.diag} invii, ${mb(o.diag_bytes)} grezzi</p>
          <table class="tbl"><tbody>${o.tables.slice(0, 8).map(t => `<tr><td>${esc(t.name)}</td><td class="n">${mb(t.bytes)}</td></tr>`).join('')}</tbody></table></div></div>
      </div>`;
  },
  async users(el) {
    if (!el.querySelector('#uq')) el.innerHTML = `<input type="search" id="uq" placeholder="Cerca nome utente o nome" aria-label="Cerca utenti"><div id="ulist" style="margin-top:10px"></div>`;
    await fillUsers(el, '');
    return null;
  },
  async rides() {
    const rs = await api.adminRides();
    if (!rs.length) return '<p class="empty">Nessun giro.</p>';
    return `<div class="tscroll"><table class="tbl"><thead><tr><th>Quando</th><th>Chi</th><th>Titolo</th><th class="n">Km</th><th class="n">Durata</th><th class="n">Vmax</th><th class="n">Piega sx/dx</th><th>Visibilità</th><th class="n">Punti</th></tr></thead><tbody>
      ${rs.map(r => `<tr><td>${fmtDate(r.started_at)}</td><td>@${esc(r.username)}</td><td>${esc(r.title)}${r.group_name ? ` <span class="pill">${esc(r.group_name)}</span>` : ''}</td><td class="n">${fmtKm(r.distance_m)}</td><td class="n">${fmtDur(r.duration_s)}</td><td class="n">${fmtInt(r.max_speed)}</td><td class="n">${fmtInt(r.max_lean_left)}° / ${fmtInt(r.max_lean_right)}°</td><td>${r.visibility === 'public' ? 'pubblico' : 'privato'}</td><td class="n">${fmtInt(r.points)}</td></tr>`).join('')}
    </tbody></table></div>`;
  },
  async diag() {
    const ds = await api.adminDiag();
    if (!ds.length) return '<p class="empty">Nessuna registrazione diagnostica ricevuta.</p>';
    return `<p class="small muted" style="margin-top:0">Le ultime 5 per persona restano sul server. Scaricale e passale a <code>node test/replay.mjs file.json.gz</code>.</p>
      <div class="list">${ds.map(d => `<div class="item" data-id="${esc(d.id)}"><div class="grow"><div class="t">${esc(d.title || 'Giro non salvato')} · @${esc(d.username)}</div>
        <div class="s">${d.started_at ? fmtDate(d.started_at) : '—'} · ${fmtDur(d.duration_s || 0)} · ${mb(d.bytes * 0.75)} · ${d.got < d.parts ? `<b style="color:var(--warn)">${d.got}/${d.parts} parti</b>` : `${d.parts} parti`} · inviata ${ago(d.created_at)}</div></div>
        <button class="btn sm" data-dl ${d.got < d.parts ? 'disabled' : ''}>Scarica</button></div>`).join('')}</div>`;
  },
  async alerts() {
    const as = await api.adminAlerts();
    if (!as.length) return '<p class="empty">Nessun allarme.</p>';
    return `<div class="tscroll"><table class="tbl"><thead><tr><th>Quando</th><th>Chi</th><th>Uscita</th><th>Stato</th><th>Posizione</th></tr></thead><tbody>
      ${as.map(a => `<tr><td>${fmtDate(a.created_at)}</td><td>@${esc(a.username)}</td><td>${esc(a.session_name || '—')}</td><td>${a.status === 'resolved' ? 'risolto' : '<b style="color:var(--bad)">inviato</b>'}</td><td>${a.lat != null ? `<a href="https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lon}#map=16/${a.lat}/${a.lon}" target="_blank" rel="noopener">${fmt1(a.lat)}, ${fmt1(a.lon)}</a>` : '—'}</td></tr>`).join('')}
    </tbody></table></div>`;
  },
};

async function fillUsers(el, q) {
  const us = await api.adminUsers(q);
  const box = el.querySelector('#ulist');
  if (!box) return;
  box.innerHTML = us.length ? `<div class="tscroll"><table class="tbl"><thead><tr><th>Utente</th><th>Nome</th><th>Iscritto</th><th>Ultimo accesso</th><th class="n">Giri</th><th class="n">Km</th><th class="n">Gruppi</th><th class="n">Diagn.</th></tr></thead><tbody>
    ${us.map(u => `<tr><td>@${esc(u.username)}${u.is_admin ? ' <span class="pill live">admin</span>' : ''}</td><td>${esc(u.display_name)}</td><td>${fmtDate(u.created_at, false)}</td><td>${u.last_sign_in_at ? ago(u.last_sign_in_at) : '—'}</td><td class="n">${u.rides}</td><td class="n">${fmtInt(u.km)}</td><td class="n">${u.groups}</td><td class="n">${u.diag}</td></tr>`).join('')}
  </tbody></table></div><p class="small muted">${us.length} ${us.length === 1 ? 'utente' : 'utenti'}</p>` : '<p class="empty">Nessun utente trovato.</p>';
}

const BIND = {
  users(el) {
    let t = null;
    el.querySelector('#uq').oninput = e => { clearTimeout(t); t = setTimeout(() => fillUsers(el, e.target.value.trim()).catch(err => toast(api.errText(err))), 250); };
  },
  diag(el) {
    $$('[data-dl]', el).forEach(b => b.onclick = async () => {
      const row = b.closest('[data-id]');
      const d = (await api.adminDiag()).find(x => x.id === row.dataset.id);
      if (!d) return;
      b.disabled = true;
      try {
        const blob = await api.adminDiagFile(d, p => { b.textContent = Math.round(p * 100) + '%'; });
        const t = new Date(d.started_at || d.created_at), p2 = n => String(n).padStart(2, '0');
        await shareFile(blob, `piega-diag-${d.username}-${t.getFullYear()}${p2(t.getMonth() + 1)}${p2(t.getDate())}-${p2(t.getHours())}${p2(t.getMinutes())}.json${d.gz ? '.gz' : ''}`);
      } catch (e) { toast(api.errText(e)); }
      b.disabled = false; b.textContent = 'Scarica';
    });
  },
};
