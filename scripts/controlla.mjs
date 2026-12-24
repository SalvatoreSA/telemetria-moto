// Controlli prima di pubblicare, in un paio di secondi e senza rete: node scripts/controlla.mjs
//   --rete     in più: migrazioni registrate nel database e versione servita dal sito
//   --moduli   prima riscrive in index.html l'elenco dei moduli da chiedere subito (dopo un import nuovo)
// Trova gli errori che in un'app senza build si scoprono solo aprendola (un nome importato che non c'è più = pagina
// bianca) e le regole di CLAUDE.md che si dimenticano. NO = non pubblicare. ATT = da guardare, può andare bene.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check as lingue } from './lingue.mjs';

// i collegamenti fra moduli si provano con vm.SourceTextModule, che Node offre solo con questa opzione
if (!vm.SourceTextModule) process.exit(spawnSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', ...process.argv.slice(1)], { stdio: 'inherit' }).status ?? 1);
process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const NET = process.argv.includes('--rete');
let no = 0, att = 0;
const say = (k, t, list = []) => { console.log(`${k.padEnd(4)}${t}`); for (const x of list.slice(0, 12)) console.log(`      ${x}`); if (list.length > 12) console.log(`      … e altri ${list.length - 12}`); };
// list: i problemi trovati (vuota = tutto a posto)
const check = (t, list, soft) => { if (!list.length) return say('OK', t); if (soft) att++; else no++; say(soft ? 'ATT' : 'NO', t, list); };
const git = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 }); } catch { return null; } };
const lines = s => (s || '').split('\n').filter(Boolean);
const read = f => fs.readFileSync(f, 'utf8');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const temp = f => /(^|\/)zz_/.test(f);     // attrezzi di prova del momento: fuori da git, non contano

const JS = walk('js').filter(f => f.endsWith('.js') && !temp(f)), sw = read('sw.js');
const tracked = lines(git('ls-files')).filter(f => fs.existsSync(f));

// ---- l'app si apre?
{
  const mods = new Map(), bad = [];
  const load = f => { if (!mods.has(f)) mods.set(f, new vm.SourceTextModule(read(f), { identifier: f })); return mods.get(f); };
  const linker = (spec, ref) => { const f = path.normalize(path.join(path.dirname(ref.identifier), spec)); if (!fs.existsSync(f)) throw new Error(`non c'è ${spec}`); return load(f); };
  for (const f of JS) {
    try { const m = load(f); if (m.status === 'unlinked') await m.link(linker); } catch (e) { const t = `${f}: ${e.message.split('\n')[0]}`; if (!bad.includes(t)) bad.push(t); }
    for (const [, s] of read(f).matchAll(/\bimport\(\s*['"`](\.[^'"`$]+)['"`]\s*\)/g)) if (!fs.existsSync(path.join(path.dirname(f), s))) bad.push(`${f}: import() di ${s}, che non c'è`);
  }
  check(`moduli: sintassi e nomi importati (${JS.length} file)`, bad);
  // il contrario: una funzione di un altro modulo usata senza importarla. Il file si carica lo stesso e si rompe solo quando ci passa
  const src = JS.map(f => [f, read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')]), names = [...new Set(src.flatMap(([, s]) => [...s.matchAll(/^export (?:async )?(?:function\*?|const|let|class) (\w+)/gm)].map(m => m[1])))];
  const used = n => new RegExp(`(?:^|[^\\w$.]|\\.\\.\\.)${n}\\(`), own = n => new RegExp(`(?:const|let|var|function\\*?|class|async|import)\\s+(?:[^;=()]*[{,\\s])?${n}\\b|[({,]\\s*(?:\\.\\.\\.)?${n}\\s*(?:[,)}=]|=>)|\\b${n}\\s*(?:=[^=]|\\([^()]*\\)\\s*\\{)`);
  const rx = names.map(n => [n, used(n), own(n)]);
  check('moduli: niente funzioni di altri moduli usate senza importarle', src.flatMap(([f, s]) => rx.filter(([, u, o]) => u.test(s) && !o.test(s)).map(([n]) => `${f}: ${n}() non è importata`)));
  // index.html chiede subito i moduli che servono all'avvio: deve essere proprio l'elenco di chi importa js/main.js, che apre js/app.js
  const at = ['js/main.js', 'js/app.js'], deps = m => m.dependencySpecifiers ?? m.moduleRequests.map(r => r.specifier);
  for (let i = 0; i < at.length; i++) for (const s of mods.has(at[i]) ? deps(mods.get(at[i])) : []) { const f = path.normalize(path.join(path.dirname(at[i]), s)); if (!at.includes(f)) at.push(f); }
  const BLOCK = /(<!-- moduli -->\n)[\s\S]*?(<!-- \/moduli -->)/, want = at.slice(1).map(f => `<link rel="modulepreload" href="${f}">\n`).join('');
  if (process.argv.includes('--moduli')) fs.writeFileSync('index.html', read('index.html').replace(BLOCK, (_, a, b) => a + want + b));
  const html = read('index.html'), got = new Set([...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m => m[1]));
  check('index.html: moduli chiesti subito (altrimenti: node scripts/controlla.mjs --moduli)', [...at.slice(1).filter(f => !got.has(f)).map(f => `manca ${f}`), ...[...got].filter(f => !at.includes(f)).map(f => `${f} all'avvio non serve`)]);
  // la protezione della pagina blocca in silenzio ciò che non conosce: servizi nuovi e gestori scritti nell'HTML
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] || '', LINK = /^(www\.(google|openstreetmap|topografix|garmin)\.\w+|waze\.com|maps\.apple\.com|leafletjs\.com|open-meteo\.com|carto\.com|salvatoresa\.github\.io)$/, code = JS.map(f => [f, read(f)]);
  const hosts = code.flatMap(([f, s]) => [...s.matchAll(/https?:\/\/(\{s\}\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/g)].map(m => [f, m[2]])).filter(([, h]) => !LINK.test(h) && !csp.includes(h));
  check('Content-Security-Policy: conosce tutti i servizi usati, niente codice scritto nell\'HTML', [...(csp ? [] : ['manca in index.html']), ...hosts.map(([f, h]) => `${f}: ${h} sarebbe bloccato`),
    ...code.filter(([, s]) => /<[a-z][^>]*\son[a-z]+="/.test(s)).map(([f]) => `${f}: onclick="…" nell'HTML non parte, serve un ascoltatore`), ...(/<script(?![^>]*\ssrc=)[^>]*>/.test(html) ? ['index.html: script scritto nella pagina'] : [])]);
}
{
  const shell = [...(sw.match(/const SHELL = \[([\s\S]*?)\];/)?.[1] || '').matchAll(/'([^']+)'/g)].map(m => m[1]);
  check('sw.js: SHELL elenca ogni file js, e niente che non esista', [
    ...JS.filter(f => !shell.includes(f) && !f.startsWith('js/lang/')).map(f => `manca ${f}: senza rete l'app non si apre`),
    ...shell.filter(f => f !== './' && !fs.existsSync(f)).map(f => `${f} non esiste: l'installazione del service worker fallisce`)]);
}
{
  const css = read('css/app.css'), code = JS.map(read).join('\n'), all = css + code;
  const def = new Set([...all.matchAll(/(--[a-z][\w-]*)\s*:/g), ...code.matchAll(/setProperty\(\s*['"`](--[\w-]+)/g)].map(m => m[1]));
  check('css: i caratteri e le immagini nominati ci sono', [...css.matchAll(/url\((?!["']?data:)["']?([^"')]+)/g)].map(m => path.normalize('css/' + m[1])).filter(f => !fs.existsSync(f)));
  check('css: ogni variabile usata è definita', [...new Set([...all.matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]).filter(v => !def.has(v)))]);
}

// ---- lingue: ogni frase tradotta, e i dizionari che ci sono sono quelli dichiarati
{
  const { n, bad } = await lingue(), said = [...read('js/i18n.js').match(/LANGS = \[(.*?)\];/)[1].matchAll(/\['(\w+)'/g)].map(m => m[1]).filter(l => l !== 'it'), files = fs.readdirSync('js/lang').map(f => f.slice(0, -3)), kept = sw.match(/js\\\/lang\\\/\(([\w|]+)\)/)?.[1].split('|') || [], same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  check(`lingue: ${n} frasi, tutte tradotte (node scripts/lingue.mjs)`, bad);
  check('lingue: js/i18n.js, js/lang/ e sw.js dicono le stesse', same(said, files) && same(said, kept) ? [] : [`i18n.js ${said}, file ${files}, sw.js ${kept}`]);
}

// ---- versione nuova rispetto a quella pubblicata
const base = git('rev-parse', '--verify', 'origin/main') ? 'origin/main' : null;
const changed = base ? [...new Set([...lines(git('diff', '--name-only', base)), ...lines(git('ls-files', '--others', '--exclude-standard'))])].filter(f => !temp(f)) : [];
const name = (s, k) => s?.match(new RegExp(`${k} = '([^']+)'`))?.[1];
if (!base) say('ATT', 'origin/main non c\'è: git fetch origin main per confrontare con la versione pubblicata');
else {
  const old = git('show', `${base}:sw.js`), served = changed.filter(f => /^(index\.html|manifest\.webmanifest|sw\.js|css\/|js\/|vendor\/|icons\/)/.test(f)), roads = changed.filter(f => f.startsWith('data/strade/'));
  check(`sw.js: CACHE nuovo se l'app è cambiata (${name(old, 'CACHE')} → ${name(sw, 'CACHE')})`, served.length && name(old, 'CACHE') === name(sw, 'CACHE') ? [`${served.length} file cambiati, ma i telefoni terrebbero la versione vecchia`] : []);
  if (roads.length) check('sw.js: ROADS nuovo se il catalogo delle strade è cambiato', name(old, 'ROADS') === name(sw, 'ROADS') ? ['i telefoni terrebbero le strade vecchie'] : []);
  const work = changed.filter(f => /^(js|css|supabase|test|scripts)\//.test(f));
  check('documenti: docs/STATO.md aggiornato insieme al lavoro', work.length && !changed.includes('docs/STATO.md') ? [`${work.length} file cambiati, STATO.md no`] : [], true);
}

// ---- regole del proprietario
const TEXT = /\.(js|mjs|cjs|ts|md|html|css|sql|sh|json|toml|webmanifest|ya?ml|txt)$/;
const mine = [...new Set([...tracked, ...changed.filter(f => fs.existsSync(f))])].filter(f => TEXT.test(f) && !/^(vendor|data|node_modules)\/|package-lock\.json$|^test\/dati\//.test(f));
const grep = (re, files = mine) => files.flatMap(f => read(f).split('\n').flatMap((l, i) => (re.test(l) ? [`${f}:${i + 1}`] : [])));
// solo il posto, mai il valore: quello che si stampa qui può finire in una conversazione
check('segreti: nessuna chiave nei file', grep(/\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.|\bsb_secret_[\w-]{8}|\bsbp_(?!0{40})[0-9a-f]{40}|\bsk-(or|ant|proj)-[\w-]{12}|\bgh[pousr]_\w{30}|-----BEGIN [A-Z ]*PRIVATE KEY|VAPID_PRIVATE\w*['"]?\s*[=:]\s*['"][\w-]{20}|postgres(ql)?:\/\/[^\s:]+:[^\s@<…]{6,}@/));
check('privacy: nessuna email personale', grep(/[\w.+-]+@(gmail|googlemail|hotmail|outlook|live|libero|yahoo|icloud|me|mac|proton\w*|pm|tiscali|virgilio|alice|tim|fastwebnet|aruba|pec)\.\w{2,}/i));
const MODEL = /\bclaude-(opus|sonnet|haiku|fable|instant|\d)|\b(opus|sonnet|haiku|fable) \d/i;
check('nessun nome di modello nei file e nei commit nuovi', [...grep(MODEL), ...(base ? lines(git('log', '--format=%h %s %b', `${base}..HEAD`)).filter(l => MODEL.test(l)).map(l => `commit ${l.slice(0, 60)}`) : [])]);
check('niente informazioni del dispositivo (user agent, piattaforma)', grep(/navigator\??\.(userAgent|userAgentData|platform|vendor|appVersion)\b/, [...JS, 'sw.js', 'index.html']));
check('file di prova zz_ fuori da git', tracked.filter(temp));
// due sbagli già fatti: la barra resta la stessa per tutta la visita (chi la prende per sbaglio la rompe ovunque), e un canale riaperto
// a mano prima che il vecchio sia chiuso resta muto
check('pagine: nessun clic messo su ogni [data-k] del documento (.setr[data-k] o dentro il proprio riquadro)', grep(/\$\$\('\[data-k\b[^)]*'\)/, JS));
{
  const bar = read('js/app.js').match(/<a href="\$\{h\}".*? data-(\w+)="\$\{k\}"/)?.[1];
  check(`barra: la sua etichetta (data-${bar}) non la usa nessun altro`, bar ? grep(new RegExp(`data-${bar}\\b|dataset\\.${bar}\\b`), JS.filter(f => f !== 'js/app.js')) : ['non la trovo in js/app.js']);
}
check('canali in tempo reale: solo con api.channel', grep(/\bsb\.(channel|removeChannel)\(/, JS.filter(f => f !== 'js/api.js')));

// ---- database
const SQL = fs.readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort(), before = base ? new Set(lines(git('ls-tree', '-r', '--name-only', base, 'supabase/migrations')).map(f => path.basename(f))) : new Set(SQL);
{
  const v = SQL.map(f => f.slice(0, 14)), bad = SQL.filter(f => !/^\d{14}_[a-z0-9_]+\.sql$/.test(f)).map(f => `${f}: il nome è AAAAMMGGhhmmss_nome.sql`);
  bad.push(...v.filter((x, i) => v.indexOf(x) !== i).map(x => `versione ${x} doppia`));
  for (const f of SQL.filter(x => !before.has(x))) {
    const s = read(`supabase/migrations/${f}`).replace(/--.*$/gm, '');
    for (const p of s.split(/(?=create\s+(?:or\s+replace\s+)?function)/i).slice(1)) if (/security\s+definer/i.test(p.split('$$')[0]) && !/set\s+search_path/i.test(p.split('$$')[0])) bad.push(`${f}: security definer senza set search_path (${p.match(/function\s+([\w.]+)/i)?.[1]})`);
    for (const [, t] of s.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([\w.]+)/gi)) if (!new RegExp(`alter\\s+table\\s+${t.replace('.', '\\.')}\\s+enable\\s+row\\s+level\\s+security`, 'i').test(s)) bad.push(`${f}: tabella ${t} senza row level security`);
  }
  check(`migrazioni: nomi e regole di sicurezza (${SQL.length} file, ${SQL.filter(f => !before.has(f)).length} nuove)`, bad);
}

// ---- base di conoscenza: i file nominati nei documenti ci sono ancora?
{
  const docs = mine.filter(f => /^(CLAUDE|README)\.md$|^docs\//.test(f) || /^\.claude\/skills\/(pubblica|diagnosi-giro|database|interfaccia|prova-app|web-moderno)\//.test(f)), miss = new Set();
  for (const d of docs) for (const [, p] of read(d).replace(/`[^`]*AAAAMMGG[^`]*`/g, "").matchAll(/`((?:js|css|docs|scripts|test|supabase|data|media|vendor|icons|\.claude)\/[\w./-]+)`/g)) if (!fs.existsSync(p) && !fs.existsSync(p.replace(/\/$/, ''))) miss.add(`${d}: ${p}`);
  check('documenti: i file nominati esistono', [...miss], true);
}
{ const dirty = lines(git('status', '--porcelain')).map(l => l.slice(3)); check('tutto committato', dirty, true); }

if (NET) {
  const out = spawnSync('./scripts/sql.sh', ['-c', 'select version from supabase_migrations.schema_migrations'], { encoding: 'utf8' }).stdout || '';
  let done = null; try { done = new Set(JSON.parse(out.split('\nHTTP')[0]).map(r => r.version)); } catch {}
  if (!done) say('ATT', 'database non raggiungibile: migrazioni non confrontate'), att++;
  else check('migrazioni: tutte applicate e registrate nel database', SQL.filter(f => !done.has(f.slice(0, 14))));
  const live = spawnSync('curl', ['-s', '-m', '20', `https://salvatoresa.github.io/telemetria-moto/sw.js?x=${Date.now()}`], { encoding: 'utf8' }).stdout;
  say('    ', `sul sito adesso: ${name(live, 'CACHE') || 'non raggiungibile'}, qui: ${name(sw, 'CACHE')}`);
}
console.log(no ? `\n${no} da sistemare prima di pubblicare${att ? `, ${att} da guardare` : ''}.` : `\nSi può pubblicare${att ? ` (${att} da guardare)` : ''}.`);
process.exit(no ? 1 : 0);
