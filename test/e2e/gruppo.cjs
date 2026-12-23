// Gruppo con due piloti: invito, permesso sulla password, uscita in diretta, voce, allarme, chiusura e replay.
// Poi la diretta col link: chi guarda non ha un account.
const { part, ok, open, signup, sleep, sensors, circle, hold, MIC, BASE } = require('./lib.cjs');
part(async browser => {
  const mic = { extra: { permissions: ['geolocation', 'accelerometer', 'gyroscope', 'microphone'] } };
  const A = await open(browser, { who: 'anna', ...mic }), B = await open(browser, { who: 'bruno', ...mic, geo: { latitude: 45.0126, longitude: 9.001 } });
  await signup(A, 'Anna Prova'); const { user: bruno } = await signup(B, 'Bruno Prova');

  // ---------------------------------------------------------------- gruppo, codice, invito
  await A.go('#/gruppi', '#new'); await A.shot('30-gruppi-vuoto'); await A.page.click('#new'); await A.page.fill('#pv', 'Gruppo prova'); await A.page.click('#pf button.primary'); await A.page.waitForSelector('#startS', { timeout: 15000 });
  const gUrl = '#' + A.page.url().split('#')[1]; await A.page.click('[data-k=invite]'); const code = await A.text('.sheet .code'); await A.shot('31-invita'); ok('gruppo creato, col codice', /^[0-9A-F]{8}$/.test(code), code);
  await B.go('#/entra/' + code, '#j'); ok('col codice si vede che gruppo è, prima di entrare', /Gruppo prova/.test(await B.text('.outing')) && /1 membro/.test(await B.text('.outing')));
  await A.page.fill('#invU', 'zz_nessuno_così'); await A.page.click('#invF button'); ok('invito a un nome che non c\'è: lo dice', await A.page.waitForFunction(() => /Nessun utente/.test(document.querySelector('.toast')?.textContent || ''), null, { timeout: 10000 }).then(() => true).catch(() => false), await A.text('.toast'));
  await A.page.fill('#invU', bruno); await A.page.click('#invF button'); await A.page.waitForFunction(() => /Invito mandato a Bruno/.test(document.body.textContent), null, { timeout: 15000 }); await A.close();
  await B.go('#/', '[data-acc]'); ok('invito nella home di chi lo riceve', /Anna Prova ti ha invitato nel gruppo Gruppo prova/.test(await B.text('.notes')), await B.text('.notes')); await B.shot('32-home-invito'); await B.page.click('[data-acc]');
  await B.page.waitForSelector('[data-k=reset]', { timeout: 15000 }); ok('un tocco e si è nel gruppo', true);

  // ---------------------------------------------------------------- permesso di reimpostare la password
  const allow = async v => { await B.go(gUrl, '[data-k=reset]'); await B.page.click('[data-k=reset]'); const was = await B.page.isChecked('#allowReset'); await B.page.setChecked('#allowReset', v); await sleep(1200); await B.close(); return was; };
  const canReset = async () => { await A.go(gUrl, '[data-k=people]', 300); await A.page.click('[data-k=people]'); await A.page.click('[data-menu]'); await A.page.waitForSelector('.sheet #rm'); const y = !!(await A.page.$('.sheet #pw')); await A.page.click('.sheet [data-close]'); await sleep(300); return y; };
  ok('permesso sulla password: spento di serie', (await allow(true)) === false); ok('chi ha creato il gruppo può reimpostarla dopo il permesso', await canReset());
  await allow(false); ok('tolto il permesso, il pulsante sparisce', !(await canReset())); await A.go(gUrl, '#startS', 400); await A.shot('33-gruppo', true);

  // ---------------------------------------------------------------- uscita in diretta, con la voce
  await A.page.click('#startS'); await A.page.fill('#pv', 'Uscita di prova'); await A.page.click('#pf button.primary'); await A.page.waitForSelector('#startBtn', { timeout: 15000 }); const sid = A.page.url().split('/').pop();
  ok('uscita: chi avvisa e chi vede, detto prima di partire', /Gruppo prova vede la tua posizione/.test(await A.text('.lead')) && /Avvisa il gruppo/.test(await A.text('[data-k=crash]')));
  await A.page.check('[data-sw=radio]'); await sleep(500); await A.shot('34-partenza-uscita'); await A.page.click('#startBtn'); await A.page.waitForSelector('.dash');
  await A.page.waitForFunction(() => document.querySelector('#talk')?.dataset.radio === 'live' || document.querySelector('#talk')?.dataset.radio === 'talk', null, { timeout: 20000 }); ok('voce: accesa alla partenza, si è in linea', true);
  let step = 0; const ride = async n => { for (let k = 0; k < n; k++) { step++; await A.ctx.setGeolocation({ latitude: 45 + step * 0.0002, longitude: 9.001, accuracy: 6 }); await sleep(1000); } }; await ride(6);
  await B.go('#/', '.hero'); ok('l\'uscita in corso compare nella home del compagno', await B.page.waitForFunction(() => /Uscita di prova/.test(document.querySelector('.notes')?.textContent || ''), null, { timeout: 15000 }).then(() => true).catch(() => false));
  await B.go('#/uscita/' + sid, '#talk'); await Promise.all([ride(8), B.page.waitForSelector('#who .item', { timeout: 25000 })]); ok('diretta: si vede dov\'è il compagno, con la velocità', /Anna Prova/.test(await B.text('#who')) && /km\/h/.test(await B.text('#who')), await B.text('#who'));
  // usciti e rientrati di corsa: il segnaposto deve muoversi ancora, e un canale solo (il 23/12 la mappa restava ferma e quello di prima aperto)
  await B.page.evaluate(async h => { for (const x of ['#/gruppi', h, '#/gruppi', h]) { location.hash = x; await new Promise(r => setTimeout(r, 120)); } }, '#/uscita/' + sid); await B.page.waitForSelector('#who .item', { timeout: 25000 }); await sleep(600);
  const at0 = await B.page.evaluate(() => document.querySelector('#map .leaflet-marker-icon')?.style.transform || ''), [, moved] = await Promise.all([ride(12), B.page.waitForFunction(was => (document.querySelector('#map .leaflet-marker-icon')?.style.transform || '') !== was, at0, { timeout: 20000 }).then(() => true).catch(() => false)]);
  const chans = await B.page.evaluate(async () => (await import('./js/api.js')).sb.getChannels().filter(c => /:sess-/.test(c.topic)).map(c => c.state)); ok('diretta: riaperta di corsa si muove ancora', moved && chans.join() === 'joined', `${at0} · canali ${chans.join()}`);
  await B.page.click('#talk'); await Promise.all([ride(8), B.page.waitForFunction(() => /Anna Prova/.test(document.querySelector('#vlist')?.textContent || ''), null, { timeout: 25000 })]); ok('voce: da casa si entra e si sente chi è in sella', true, await B.text('#vlist')); await B.shot('35-uscita-in-diretta', true);
  await A.page.waitForSelector('#glist .vo, #glist .gitem', { timeout: 15000 }); ok('voce: sul cruscotto si vede chi è in linea', /Bruno Prova/.test(await A.text('#glist')), await A.text('#glist'));
  // anche Bruno è in strada, circa 1 km più a nord di dove sarà Anna
  await B.page.evaluate(async ([sid, lat]) => { const api = await import('./js/api.js'); await api.pushPosition({ lat, lon: 9.001, speed: 48, heading: 0, session_id: sid, follow_token: null, notify_ids: [] }); }, [sid, 45 + (step + 6) * 0.0002 + 0.0088]);
  await Promise.all([ride(6), A.page.waitForFunction(() => /\d (m|km)/.test(document.querySelector('#glist')?.textContent || ''), null, { timeout: 30000 })]); const far = await A.text('#glist'); ok('cruscotto di gruppo: il compagno e quanto è lontano', /1,[01] km|[89]\d0 m/.test(far), far); await A.shot('36-cruscotto-di-gruppo'); await A.shotLand('36b-cruscotto-di-gruppo-orizzontale');
  // Bruno non si fa più sentire. Poco prima sullo stesso riquadro c'era l'avviso dello schermo, che si toglie da sé: questo no, finché non lo si legge
  await A.page.evaluate(() => { window.__schermoNo = true; window.__schermo[0].release(); }); await ride(5); const dim = await A.text('#dnote'); await A.page.evaluate(() => { window.__schermoNo = false; }); await A.page.click('#awTry');
  await B.page.evaluate(async ([sid, lat]) => { const api = await import('./js/api.js'); await api.pushPosition({ lat, lon: 9.001, speed: 48, heading: 0, session_id: sid, follow_token: null, notify_ids: [], updated_at: new Date(Date.now() - 100e3).toISOString() }); }, [sid, 45 + step * 0.0002 + 0.0088]);
  await Promise.all([ride(10), A.page.waitForFunction(() => { const n = document.querySelector('#dnote'); return !n.hidden && /non invia la posizione/.test(n.textContent); }, null, { timeout: 30000 }).catch(() => {})]); await ride(3);
  ok('cruscotto: un compagno che non si sente più, e l\'avviso resta', /Lo schermo può spegnersi/.test(dim) && await A.page.isVisible('#qOk') && /Bruno Prova non invia la posizione/.test(await A.text('#dnote')), await A.text('#dnote')); await A.page.click('#qOk').catch(() => {});

  // ---------------------------------------------------------------- allarme del compagno
  await B.page.evaluate(async sid => { const api = await import('./js/api.js'); await api.raiseAlert({ session_id: sid, lat: 45.0145, lon: 9.001, notify_ids: [], follow_token: null }); }, sid);
  await A.page.waitForSelector('#dalert:not([hidden])', { timeout: 25000 }); ok('cruscotto: allarme del compagno ben visibile', /potrebbe essere caduto/.test(await A.text('#dalert')), await A.text('#dalert')); await sleep(2500); ok('l\'allarme compare una volta sola', await A.page.isHidden('#dnote')); await A.shot('37-allarme-compagno');
  await B.go('#/uscita/' + sid, '#alerts .alert'); ok('l\'allarme è anche nella pagina dell\'uscita', /Possibile caduta: Tu/.test(await B.text('#alerts')), await B.text('#alerts')); await B.page.click('#alerts .alert'); await B.page.waitForSelector('#res', { timeout: 15000 }); await sleep(800); await B.shot('38-allarme', true); await B.page.click('#res'); await sleep(1200);

  // Bruno finisce per primo (la sua posizione si spegne) e solo dopo chiude l'uscita, con Anna ancora in giro: non ci si vede più, e il cruscotto lo dice (poi si riapre)
  await B.page.evaluate(async () => { await (await import('./js/api.js')).stopPosition(); }); const gone = A.page.waitForFunction(() => /Nessun compagno/.test(document.querySelector('#glist').textContent), null, { timeout: 15000 }).catch(() => {}); await ride(4); await gone;
  await B.page.evaluate(async sid => { await (await import('./js/api.js')).endSession(sid); }, sid);
  const seen = A.page.waitForFunction(() => /uscita è stata chiusa/.test(document.querySelector('.toast')?.textContent || ''), null, { timeout: 45000, polling: 200 }).then(() => A.shot('38b-uscita-chiusa-in-giro')).then(() => true).catch(() => false);
  await ride(12); const told = await seen, near = await A.text('#glist'); ok('uscita chiusa da un altro: il cruscotto lo dice, e il giro continua', told && /Uscita chiusa/.test(near) && !/\d (m|km)/.test(near), near);
  await B.page.evaluate(async sid => { const { sb } = await import('./js/api.js'); await sb.from('group_sessions').update({ ended_at: null }).eq('id', sid); }, sid);

  // ---------------------------------------------------------------- fine uscita, replay di tutti, confronto
  await ride(6); await hold(A.page, '#stop'); await A.page.waitForSelector('#sv', { timeout: 10000 }); ok('salvataggio: il giro va al gruppo', /visibile a tutto il gruppo/.test(await A.text('#sv'))); await A.page.click('#sv button.primary'); await A.page.waitForSelector('#shareBtn', { timeout: 40000 });
  await B.page.evaluate(async sid => {
    const api = await import('./js/api.js'), s = await api.getSession(sid), S = []; for (let i = 0; i < 420; i++) S.push({ t: i * 100, la: 45.0002 + i * 0.000018, lo: 9.001, s: 72, l: 0, k: 0, gx: 0, gy: 0, al: 100 });
    const id = crypto.randomUUID(); await api.saveRide({ id, t0: Date.now() - 60000, samples: S, title: s.name, group_id: s.group_id, session_id: sid }); for (let i = 0; i < 60 && (await api.myPending()).some(p => p.id === id); i++) await new Promise(r => setTimeout(r, 500));
  }, sid);
  await A.go('#/uscita/' + sid, '#end', 600); ok('uscita ancora aperta: diretta o «Rivedi»', !!(await A.page.$('#mode [data-m=replay]')) && /Già arrivati/.test(await A.text('.page'))); await A.page.click('#end'); await A.page.click('.sheet #ok'); await A.page.waitForSelector('#pp', { timeout: 20000 });
  ok('uscita chiusa: si rivede con tutti', (await A.page.$$('#who .item')).length === 2, (await A.texts('#who .item')).join(' | ')); await A.page.selectOption('#sp', '4'); await A.page.click('#pp'); await sleep(2500);
  ok('replay di gruppo: il tempo scorre', !/^0:00 /.test(await A.text('#tm')), await A.text('#tm')); await A.shot('39-uscita-replay', true); await A.shotLand('39b-uscita-replay-orizzontale');
  await A.page.click('#cmp'); await A.page.waitForSelector('#p-confronto #cmpWho', { timeout: 30000 }); ok('«Confronta curva per curva» apre il giro già sul confronto', /Bruno Prova/.test(await A.text('#cmpWho')), await A.text('#cmpWho'));
  await B.go('#/notifiche', '.page .item, .page .empty', 500); ok('avvisi: a Bruno è arrivata l\'uscita', /Uscita di prova|Gruppo prova/.test(await B.text('.page')), (await B.texts('.list .item')).slice(0, 2).join(' | ')); await B.shot('40-avvisi', true);

  // ---------------------------------------------------------------- diretta col link, senza account
  await A.go('#/registra', '#rows', 500); await sensors(A.page); await A.page.check('[data-sw=shareLive]'); await sleep(300); await A.page.check('[data-sw=radio]'); await sleep(400);
  await A.page.click('[data-k=sensors]'); await A.page.click('#calBtn'); await A.page.waitForSelector('#probe:not([hidden])', { timeout: 12000 }); await A.page.click('#probeSkip'); await sleep(400); await A.page.click('#probeSkip'); await A.page.waitForSelector('#probe', { state: 'hidden', timeout: 5000 }); await A.close();
  await A.page.click('#startBtn'); await A.page.waitForSelector('.dash #shareLink'); await A.page.evaluate(() => { window.__sim.yaw = -0.2 * 180 / Math.PI; navigator.share = x => { window.__url = x.url; return Promise.resolve(); }; });
  const at = circle(100, 20); let q = 0; const go = async n => { for (let k = 0; k < n; k++) { await A.ctx.setGeolocation(at(q++)); await sleep(1000); } }; await go(5); await A.page.click('#shareLink'); await sleep(400);
  const link = await A.page.evaluate(() => window.__url); ok('cruscotto: il link della diretta', /#\/segui\//.test(link || ''), link);
  const O = await open(browser, { who: 'ospite', ...mic }); await O.page.goto(link || BASE); await O.page.waitForSelector('.dash.follow', { timeout: 20000 }); await go(12);
  const follow = () => O.page.evaluate(() => ({ spd: +document.querySelector('#spd').textContent, r: parseInt(document.querySelector('#mxR').textContent), who: document.querySelector('#who').textContent, st: document.querySelector('#st').textContent }));
  // il verso (destra o sinistra) si impara dalle prime curve: col computer carico può volerci qualche secondo in più
  let f = await follow(); for (let k = 0; k < 8 && !(Math.abs(f.r - 22) <= 5); k++) { await go(1); f = await follow(); }
  ok('chi segue vede lo stesso cruscotto, in diretta', Math.abs(f.spd - 72) <= 6 && Math.abs(f.r - 22) <= 5 && f.who === 'Anna Prova' && f.st === 'In diretta', JSON.stringify(f)); await O.shot('41-diretta-col-link');
  ok('chi segue può parlare col pilota', await O.page.waitForSelector('#talk:not([hidden])', { timeout: 8000 }).then(() => true).catch(() => false)); await O.page.click('#talk').catch(() => {}); await go(8); ok('voce fra pilota e chi lo segue', /Anna Prova/.test(await O.text('#glist')), await O.text('#glist'));
  await hold(A.page, '#stop'); await sleep(1500); if (await A.page.$('#sv')) { await A.page.click('#drop'); await sleep(400); await A.page.locator('.sheet .btn.danger').last().click(); } await sleep(11000);
  ok('giro finito: chi segue lo sa', /Ha finito il giro/.test(await O.text('#st')), await O.text('#st'));
}, { args: MIC });
