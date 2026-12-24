// Le traduzioni sono complete? node scripts/lingue.mjs   (lo chiama anche scripts/controlla.mjs)
//   --elenco        tutte le frasi dell'app, una per riga, col file dove stanno
//   --mancanti en   solo quelle che mancano in una lingua, pronte da aggiungere a js/lang/en.js
// Per ogni frase scritta in $t (js/i18n.js) guarda che in ogni dizionario di js/lang/ ci sia, che abbia gli stessi valori {0} {1}, gli stessi
// elementi HTML e gli stessi spazi ai bordi; e che nei dizionari non ne restino di vecchie.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), DIR = path.join(ROOT, 'js/lang');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? (e.name === 'lang' ? [] : walk(path.join(d, e.name))) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
const cook = raw => new Function('return `' + raw.replace(/`/g, '\\`').replace(/\\\\`/g, '\\`') + '`')();

// Dopo un «${», dove finisce il valore: si saltano stringhe, altri modelli e parentesi annidate
function skip(s, i) {
  for (let d = 1; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"') { for (i++; s[i] !== c; i++) if (s[i] === '\\') i++; }
    else if (c === '`') { for (i++; s[i] !== '`'; i++) { if (s[i] === '\\') i++; else if (s[i] === '$' && s[i + 1] === '{') i = skip(s, i + 2) - 1; } }
    else if (c === '{') d++; else if (c === '}' && !--d) return i + 1;
  }
  throw new Error('modello non chiuso');
}
// Le frasi di un file: [[frase, riga]…]
export function phrases(src) {
  const out = [], line = i => src.slice(0, i).split('\n').length;
  for (const m of src.matchAll(/(?<![\w$.])\$t(\(\s*(['"])|`)/g)) {
    const lead = src.slice(src.lastIndexOf('\n', m.index) + 1, m.index); if (/^\s*(\/\/|\*)/.test(lead) || /\/\/ .*$/.test(lead.replace(/https?:\/\//g, ''))) continue;      // un esempio in un commento
    let i = m.index + m[0].length, k = '', n = 0, from = i;
    if (m[2]) { while (src[i] !== m[2]) i += src[i] === '\\' ? 2 : 1; k = new Function('return ' + m[2] + src.slice(from, i) + m[2])(); }
    else { for (; src[i] !== '`';) { if (src[i] === '\\') i += 2; else if (src[i] === '$' && src[i + 1] === '{') { k += cook(src.slice(from, i)) + `{${n++}}`; i = from = skip(src, i + 2); } else i++; } k += cook(src.slice(from, i)); }
    out.push([k, line(m.index)]);
  }
  return out;
}
export function all() {
  const K = new Map(); for (const f of walk(path.join(ROOT, 'js'))) if (!f.endsWith('i18n.js')) for (const [k, l] of phrases(fs.readFileSync(f, 'utf8'))) { if (!K.has(k)) K.set(k, []); K.get(k).push(`${path.relative(ROOT, f)}:${l}`); }
  return K;
}
const holes = s => (s.match(/\{\d+\}/g) || []).sort().join(), tags = s => (s.match(/<\/?[a-z][^>]*>/g) || []).map(t => t.replace(/\{\d+\}/g, '{}')).sort().join(), note = /\|[^|<>]*$/;
export async function check() {
  const K = all(), bad = [];
  for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(x => x.endsWith('.js')) : []) {
    const D = (await import(pathToFileURL(path.join(DIR, f)))).default, L = f.slice(0, -3), say = (k, t) => bad.push(`${L}: ${t} · «${k.slice(0, 90)}» ${K.get(k)?.[0] || ''}`);
    for (const k of K.keys()) {
      const v = D[k], it = k.replace(note, ''); if (v == null) { say(k, 'manca'); continue; }
      if (holes(v) !== holes(it)) say(k, `valori diversi (${holes(v) || 'nessuno'} invece di ${holes(it) || 'nessuno'})`);
      if (tags(v) !== tags(it)) say(k, 'elementi HTML diversi');
      if (v.match(/^ */)[0] !== it.match(/^ */)[0] || v.match(/ *$/)[0] !== it.match(/ *$/)[0]) say(k, 'spazi ai bordi diversi');
    }
    for (const k of Object.keys(D)) if (!K.has(k)) say(k, 'non serve più');
  }
  return { n: K.size, bad };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const K = all(), only = process.argv.includes('--mancanti') ? process.argv[process.argv.indexOf('--mancanti') + 1] : null;
  if (process.argv.includes('--elenco')) for (const [k, at] of K) console.log(`${at[0]}\t${JSON.stringify(k)}`);
  else if (only) { const D = (await import(pathToFileURL(path.join(DIR, only + '.js')))).default; for (const [k, at] of K) if (D[k] == null) console.log(`  // ${at[0]}\n  ${JSON.stringify(k)}: ${JSON.stringify(k)},`); }
  else { const { n, bad } = await check(); for (const b of bad.slice(0, 60)) console.log('NO  ' + b); console.log(`${n} frasi, ${bad.length ? bad.length + ' da sistemare' : 'tutte tradotte'}`); process.exitCode = bad.length ? 1 : 0; }
}
