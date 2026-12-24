// Prove complete nel browser (Playwright), a parti: ognuna crea i suoi utenti e non dipende dalle altre.
//   node test/e2e.cjs                  tutte, due alla volta (circa 7 minuti)
//   node test/e2e.cjs giro gruppo      solo quelle
// BASE=http://localhost:8080/ (o il sito vero), SHOTS=cartella salva le schermate, SAFE=1 simula le zone riservate
// di iPhone a tutto schermo, ADMIN_SQL=1 prova anche il backoffice (parte pc), PAR=1 una parte alla volta.
// Gli utenti di prova "zz_e2…" restano sul database vero: alla fine si cancellano
// (delete from auth.users where email like 'zz\_%@users.piega.app').
const { spawn } = require('child_process'), path = require('path'), fs = require('fs');
const DIR = path.join(__dirname, 'e2e');
// le più lunghe per prime, così le due file finiscono insieme
const ORDER = ['giro', 'gruppo', 'tocca', 'replay', 'strade', 'account', 'coach', 'aspetto', 'pc', 'flusso', 'senzarete'];
const all = fs.readdirSync(DIR).filter(f => f !== 'lib.cjs').map(f => f.replace('.cjs', '')).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
const want = process.argv.slice(2), bad = want.filter(w => !all.includes(w));
if (bad.length) { console.log(`Parti che non esistono: ${bad.join(', ')}. Ci sono: ${all.join(', ')}.`); process.exit(2); }

const run = name => new Promise(done => {
  let out = ''; const p = spawn(process.execPath, [path.join(DIR, name + '.cjs')], { env: { ...process.env, PART: name } }), more = d => { out += d; };
  p.stdout.on('data', more); p.stderr.on('data', more);
  p.on('close', code => { console.log(`\n=== ${name}\n${out.trimEnd()}`); done({ name, code, users: (out.match(/· utenti (zz_.*)$/m) || [])[1] || '' }); });
});
(async () => {
  const queue = want.length ? want : all, got = [], lane = async () => { while (queue.length) got.push(await run(queue.shift())); };
  await Promise.all(Array.from({ length: Math.min(+process.env.PAR || 2, queue.length) }, lane));
  const red = got.filter(g => g.code).map(g => g.name);
  console.log(`\nutenti di prova: ${got.map(g => g.users).filter(Boolean).join(', ')}`);
  console.log(red.length ? `FALLITE: ${red.join(', ')}` : `tutte superate: ${got.map(g => g.name).join(', ')}`);
  process.exit(red.length ? 1 : 0);
})();
