// Lingue. Il testo di partenza è l'italiano, scritto nel codice dove serve: $t`Curva ${n} di ${tot}`. Chi usa un'altra lingua scarica il
// suo dizionario (js/lang/en.js…), che per chiave ha la frase italiana: «Curva {0} di {1}» → «Corner {0} of {1}». Una frase che manca nel
// dizionario resta in italiano: meglio una riga nella lingua sbagliata che una pagina vuota. scripts/lingue.mjs dice quali mancano.
//
// Regole per scrivere un testo nuovo
//   · la frase intera in un solo $t, coi suoi <b> e i suoi numeri: a pezzi, in tedesco le parole non tornano al loro posto;
//   · singolare e plurale con due frasi: n === 1 ? $t`un giro` : $t`${n} giri`;
//   · i numeri coi formattatori di js/ui.js, le date con LOCALE: la virgola è italiana, tedesca, francese e spagnola, non inglese;
//   · la stessa parola con due sensi diversi si distingue con una nota dopo «|», che non si vede: $t('Apri|gas').
//
// Il dizionario arriva prima di tutto il resto: js/main.js lo carica e solo dopo apre l'app, così vanno bene anche i testi scritti nelle
// costanti in cima ai moduli. (Un await in cima a questo file farebbe lo stesso, ma Safari a volte non lo aspetta.) Per cambiare lingua si
// ricarica la pagina.
export const LANGS = [['it', 'Italiano'], ['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español']];
const KEY = 'piega_lingua', has = c => LANGS.some(([k]) => k === c), page = typeof document !== 'undefined';

// La lingua scelta nelle impostazioni ('' = come il telefono)
export const langChoice = () => { try { const c = localStorage.getItem(KEY); return has(c) ? c : ''; } catch { return ''; } };
// Come il telefono: la prima delle sue lingue che c'è qui; se non ce n'è nessuna l'inglese, che è più facile capire
const auto = () => { const L = (page && navigator.languages?.length ? navigator.languages : [page && navigator.language || 'it']).map(l => String(l).slice(0, 2).toLowerCase()); return L.find(has) || 'en'; };
export const LANG = page ? langChoice() || auto() : 'it';
export const LOCALE = { it: 'it-IT', en: 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES' }[LANG];
export function setLang(c) { try { if (has(c)) localStorage.setItem(KEY, c); else localStorage.removeItem(KEY); } catch {} location.reload(); }

let dict = null;
// Da chiamare una volta, prima di importare il resto dell'app
export async function loadLang() {
  if (LANG !== 'it') try { dict = (await import(`./lang/${LANG}.js`)).default; } catch (e) { console.warn('lingua', e); }
  if (page) document.documentElement.lang = dict ? LANG : 'it';
}

const note = /\|[^|<>]*$/, missing = new Set();
const find = k => { const v = dict?.[k]; if (v == null && dict && !missing.has(k)) missing.add(k); return v ?? k.replace(note, ''); };
// le frasi che il dizionario non ha (per le prove)
export const untranslated = () => [...missing];

// $t`testo con ${valori}` oppure $t('testo fisso')
const keys = new WeakMap();
export function $t(s, ...v) {
  if (typeof s === 'string') return dict || s.includes('|') ? find(s) : s;
  if (!dict) { const o = s.reduce((a, x, i) => a + v[i - 1] + x); return s[s.length - 1].includes('|') ? o.replace(note, '') : o; }
  let k = keys.get(s); if (k == null) keys.set(s, k = s.reduce((a, x, i) => `${a}{${i - 1}}${x}`));
  return find(k).replace(/\{(\d+)\}/g, (_, i) => v[i]);
}
// per le prove: un dizionario messo a mano
export const useDict = d => { dict = d; missing.clear(); };
