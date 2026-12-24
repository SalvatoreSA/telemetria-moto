// Prove del coach (js/phases.js, js/coach.js) con piloti simulati, ognuno col suo difetto: node test/coach-tests.mjs
// Il coach deve trovare quel difetto, non inventarne a chi guida pulito, tacere quando le curve sono poche e accorgersi se un esercizio ha
// funzionato. Il rumore è quello dei telefoni veri (docs/SENSORI.md): piega ±2° che cambia piano, accelerometro ±0,03 G con una deriva.
import { curves } from '../js/track.js';
import { prep, phases } from '../js/phases.js';
import { rideCoach, notes, program, changes, sides, judge, rateAbove, study, goalOf, SKILLS, ORDER } from '../js/coach.js';
import { rideScore } from '../js/score.js';
import { ridden } from './riders.mjs';

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? '  ·  ' + detail : ''}`); };
const coach = (S, past = []) => { const cv = curves(S), sc = rideScore(S, cv); return rideCoach(S, cv, sc, past); }, part = (R, k) => R.parts.find(p => p.key === k);
const say = R => `${R.n} curve · ${R.parts.map(p => `${p.key} ${p.v == null ? '–' : p.v.toFixed(2)}${{ bad: '!', good: '+', few: '?', mid: '' }[p.state]}`).join(', ')} → ${R.now?.key || 'niente'}`;

// ---------------------------------------------------------------- le fasi di una curva
{
  const S = ridden(1, () => ({ brake: [0.45, 24], trail: 0.7, lead: 1 }), { noise: 0, n: 8 }), cv = curves(S), P = prep(S), F = cv.map((c, i) => phases(P, c, cv[i - 1])).filter(Boolean), avg = f => F.reduce((s, p) => s + f(p), 0) / F.length;
  check('fasi: tutte le curve lette, con la piega tenuta e non il picco', F.length === 8 && Math.abs(avg(p => p.top) - 21) < 2, `${F.length}, ${avg(p => p.top).toFixed(1)}°`);
  check('fasi: come si arriva (picco, km/h persi, freno portato in piega)', Math.abs(avg(p => p.slow.g) - 0.42) < 0.06 && Math.abs(avg(p => p.slow.drop) - 24) < 4 && F.every(p => p.slow.trail), `${avg(p => p.slow.g).toFixed(2)} G, ${avg(p => p.slow.drop).toFixed(0)} km/h, piega a fine frenata ${avg(p => p.slow.lean).toFixed(0)}°`);
  check('fasi: il gas riaperto un secondo prima di rialzare la moto', Math.abs(avg(p => p.lead) - 1) < 0.5, `${avg(p => p.lead).toFixed(2)} s`);
  const D = ridden(2, () => ({ dip: 1, again: 1 }), { noise: 0, n: 8 }), dv = curves(D), Q = prep(D), E = dv.map((c, i) => phases(Q, c, dv[i - 1])).filter(Boolean);
  check('fasi: moto rialzata e ributtata giù, secondo rallentamento', E.filter(p => p.dip > 5).length >= 7 && E.filter(p => p.again >= 0.15).length >= 7 && F.every(p => p.dip < 2 && !p.again), `${E.map(p => p.dip.toFixed(0)).join(' ')} ° · ${E.map(p => p.again.toFixed(2)).join(' ')} G`);
  // salita del 6%: l'accelerometro legge 0,06 G in più, la velocità no
  const U = S.map(p => ({ ...p, gy: p.gy - 0.06 })), uv = curves(U), UP = prep(U), V = uv.map((c, i) => phases(UP, c, uv[i - 1])).filter(Boolean);
  check('fasi: una salita non diventa gas chiuso', V.reduce((s, p) => s + p.shut, 0) / V.length < 0.12, `gas chiuso ${(100 * V.reduce((s, p) => s + p.shut, 0) / V.length).toFixed(0)}% della percorrenza`);
}

// ---------------------------------------------------------------- la statistica
{
  check('quanto è sicura una quota: 3 su 10 non è un\'abitudine, 30 su 100 sì', rateAbove(3, 10, 0.2) < 0.8 && rateAbove(30, 100, 0.2) > 0.98 && rateAbove(0, 12, 0.1) < 0.2, `${rateAbove(3, 10, 0.2).toFixed(2)}, ${rateAbove(30, 100, 0.2).toFixed(2)}, ${rateAbove(0, 12, 0.1).toFixed(2)}`);
  check('con poche curve non si giudica', ORDER.every(k => judge(k, [SKILLS[k].min - 1, 0.9, 0.1]).state === 'few'));
  check('l\'obiettivo sta fra dove si è e un punto forte', ORDER.every(k => { const s = SKILLS[k], v = s.up ? s.bad - 0.05 : s.bad + 0.2, g = goalOf(k, v); return s.up ? g > v && g <= s.good : g < v && g >= s.good; }));
}

// ---------------------------------------------------------------- un pilota pulito: niente difetti inventati
{
  const N = 60; let bad = 0, side = 0, soft = 0; const first = coach(ridden(500));
  for (let i = 0; i < N; i++) { const R = coach(ridden(500 + i)); bad += R.parts.filter(p => p.state === 'bad').length; side += R.sides.length > 0; soft += !!R.now; }
  check('pilota pulito: nessun limite inventato', bad <= 1, `${bad} su ${N * ORDER.length} giudizi · ${say(first)}`);
  check('pilota pulito: destra e sinistra uguali restano uguali', side <= N * 0.05, `${side} giri su ${N} con una differenza che non c'è`);
  check('pilota pulito: quasi mai un esercizio senza motivo', soft <= N * 0.15, `${soft} su ${N}`);
}

// ---------------------------------------------------------------- un difetto alla volta: il coach lo trova, ed è quello che fa allenare
const RIDERS = {
  correzione: ['rallenta di nuovo a moto già piegata', { again: 0.5 }], linea: ['rialza la moto e la ributta giù', { dip: 0.55 }], gas: ['resta a gas chiuso in percorrenza', { shut: 0.6, lead: 0.4 }],
  uscita: ['riapre il gas quando la moto è già dritta', { lead: -0.6 }], frenata: ['rallenta a lungo e piano', { brake: [0.2, 22] }], rilascio: ['finisce sempre di frenare da dritto', { trail: -0.4 }], freno: ['frena forte a moto molto piegata', { brake: [0.6, 34], trail: 1.9, lean: 27 }],
};
for (const [key, [what, h]] of Object.entries(RIDERS)) {
  const N = 12; let seen = 0, asked = 0, other = 0, R = null; for (let i = 0; i < N; i++) { R = coach(ridden(900 + i * 7, () => h)); seen += part(R, key).state === 'bad'; asked += R.now?.key === key; other += R.parts.filter(p => p.key !== key && p.state === 'bad').length; }
  check(`difetto trovato: ${what}`, seen >= N * 0.8 && asked >= N * 0.75 && other <= N * 0.25, `visto ${seen}, scelto ${asked} su ${N}, altri limiti ${other} · ${say(R)}`);
}

// ---------------------------------------------------------------- un lato solo, pochi dati, niente sensori
{
  const N = 10; let ok = 0, wrong = 0; for (let i = 0; i < N; i++) { const L = [0, 1, 2].map(j => notes(ridden(2000 + i * 11 + j, d => (d > 0 ? { shut: 0.55, lead: 0.3 } : {})))), q = sides(L); ok += q.some(x => x.key === 'gas' && x.d > 0.2); wrong += q.some(x => x.key === 'gas' && x.d < 0); }
  check('un lato solo: a destra tiene il gas chiuso, e si vede', ok >= 9 && !wrong, `${ok} su ${N}`);
  const few = coach(ridden(3, () => ({ dip: 1 }), { n: 5 })); check('cinque curve: i numeri sì, i giudizi no', few.n >= 3 && few.parts.every(p => p.state === 'few') && !few.now, say(few));
  const gps = ridden(4).map(({ k, w, ...p }) => ({ ...p, l: 0, gx: 0 })); check('senza sensori non si inventa niente', notes(gps) === null);
  const slow = coach(ridden(5, () => ({ lean: 9 }))); check('un giro tranquillo non è un giro sbagliato', slow.parts.every(p => p.state !== 'bad') && !slow.now, `${slow.n} curve giudicate`);
}

// ---------------------------------------------------------------- l'esercizio, un giro dopo l'altro
{
  const of = (i, h) => notes(ridden(3000 + i * 17, () => h)), Bad = { dip: 0.6 }, L = [0, 1, 2].map(i => of(i, Bad)).concat([3, 4, 5].map(i => of(i, {}))), at = n => program(L.slice(0, n));
  check('esercizio: scelto al primo giro, resta finché non è a posto', at(1).now?.key === 'linea' && at(3).now?.key === 'linea' && at(3).now.from === 0 && at(3).last.how !== 'done', `base ${at(1).now?.base.toFixed(2)}, obiettivo ${at(1).now?.goal}`);
  check('esercizio: un giro buono non basta, due sì', at(4).now?.key === 'linea' && at(5).log.some(q => q.key === 'linea' && q.how === 'done'), `dopo il quarto ${at(4).last?.how}, dopo il quinto ${at(5).last?.how}`);
  const again = program([...L, of(9, Bad)]); check('esercizio: se il difetto torna, torna anche lui', again.now?.key === 'linea' && again.now.back, `${again.now?.key}${again.now?.back ? ', tornato' : ''}`);
  const stuck = program(Array.from({ length: 6 }, (_, i) => of(20 + i, Bad))); check('esercizio: quattro giri senza migliorare, si cambia modo', stuck.now?.key === 'linea' && stuck.now.way === 1, `modo ${stuck.now?.way}`);
  const both = { dip: 0.6, shut: 0.55, lead: 0.4 }, left = program(Array.from({ length: 10 }, (_, i) => of(40 + i, both))); check('esercizio: dopo otto giri a vuoto si passa all\'altro difetto', left.log.some(q => q.how === 'left') && left.now && left.now.key !== left.log[0].key, `${left.log.map(q => `${q.key} ${q.how}`).join(', ')} → ${left.now?.key || 'niente'}`);
  const soft = { brake: [0.2, 22] }, first = program([0, 1, 2].map(i => of(60 + i, soft)).concat([3, 4].map(i => of(60 + i, { ...soft, ...Bad })))); check('esercizio: una base che cede viene prima della strada da guadagnare', first.log.some(q => q.key === 'frenata' && q.how === 'later') && first.now?.key === 'linea', `${first.log.map(q => `${q.key} ${q.how}`).join(', ')} → ${first.now?.key}`);
  const ch = changes(L); check('che cosa è cambiato: la linea, in meglio', ch.some(q => q.key === 'linea' && q.good), ch.map(q => `${q.key} ${q.from.toFixed(2)}→${q.to.toFixed(2)}`).join(', '));
  let false_ = 0; for (let i = 0; i < 20; i++) false_ += changes([0, 1, 2, 3].map(j => of(200 + i * 5 + j, {}))).length > 0; check('che cosa è cambiato: a chi guida uguale quasi mai niente', false_ <= 5, `${false_} volte su 20`);
}

// ---------------------------------------------------------------- appunti: piccoli, ripetibili, e la strada non conta
{
  const S = ridden(77, () => ({ dip: 0.4 })), a = JSON.stringify(notes(S)), b = JSON.stringify(notes(S)), t = Date.now(); for (let i = 0; i < 5; i++) coach(S); const ms = (Date.now() - t) / 5;
  check('appunti del giro: sempre gli stessi, meno di 1 kB', a === b && a.length < 1000, `${a.length} byte`); check('coach: meno di 100 ms a giro', ms < 100, `${ms.toFixed(0)} ms`);
  const R = coach(S), s = study(S); check('le curve da andare a vedere sono quelle col difetto', part(R, 'linea').bad.length > 0 && part(R, 'linea').bad.every(i => s.list[i].dip > 5) && part(R, 'linea').best.every(i => s.list[i].dip <= 5), part(R, 'linea').bad.map(i => `curva ${i + 1}: ${s.list[i].dip.toFixed(0)}°`).join(', '));
}

const fails = results.filter(r => !r).length;
console.log(`\n${results.length - fails}/${results.length} controlli superati`);
process.exit(fails ? 1 : 0);
