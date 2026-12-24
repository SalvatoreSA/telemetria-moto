// Tema dell'app: chiaro (quello di sempre, un foglio di misura), scuro, o come il telefono. Lo accende js/avvio.js prima che la pagina si
// disegni (attributo data-theme su <html>), i colori stanno in css/app.css. Qui: la scelta, e i colori per ciò che si disegna dal codice:
// tele, mappe e scena 3D non leggono il CSS. Cruscotto e allarme sono neri sempre, l'immagine del riepilogo è chiara sempre.
import { $t } from './i18n.js';

const KEY = 'piega_tema', root = globalThis.document?.documentElement;
export const THEMES = [['', $t('Chiaro')], ['scuro', $t('Scuro')], ['auto', $t('Come il telefono')]];
export const themeChoice = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
export function setTheme(v) { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch {} window.piegaTema?.(); }
export const isDark = () => root?.dataset.theme === 'dark';
// il valore di un colore del CSS: ink('text'), ink('left')…
export const ink = name => getComputedStyle(root).getPropertyValue('--' + name).trim();
// una linea sulla mappa: il tratto, e l'alone che lo stacca da quello che c'è sotto
export const mapInk = () => ({ line: ink('text'), halo: isDark() ? '#121316' : '#fff' });

// I colori della scena 3D: la carta e l'inchiostro, nei due temi. sheet3d() li sceglie quando il replay si apre
const LIGHT = { paper: '#f7f7f4', text: '#111214', muted: '#66686d', grid: '#e0e0da', tick: '#c4c4be', tick2: '#8f9196', left: '#1c66d0', right: '#a85200', max: '#ff2a3d', road: '#b9bbb9', other: '#e3e3de', side: '#ecece7', line: '#ffffff', water: '#dfe5ea', track: '#e0e0da', veil: 'rgba(247,247,244,.9)', cmp: ['#7c4dff', '#0b8f82'] };
const DARK = { paper: '#121316', text: '#eceef1', muted: '#9a9da6', grid: '#202227', tick: '#3a3d44', tick2: '#777b85', left: '#4da3ff', right: '#ffb340', max: '#ff2a3d', road: '#44474e', other: '#26282d', side: '#1c1e22', line: '#c9ccd2', water: '#17222c', track: '#2a2c32', veil: 'rgba(18,19,22,.88)', cmp: ['#b79bff', '#45c9ba'] };
export const INK = { ...LIGHT };
export const sheet3d = () => Object.assign(INK, isDark() ? DARK : LIGHT);
