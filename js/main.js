// Il primo modulo dell'app: prima la lingua (js/i18n.js), poi tutto il resto. Se un pezzo non arriva lo dice js/avvio.js.
import { loadLang } from './i18n.js';

loadLang().then(() => import('./app.js')).catch(e => { console.error(e); window.piegaPersa?.(); });
