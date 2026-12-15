// Valori pubblici: finiscono comunque nel browser di chi usa l'app.
export const SUPABASE_URL = 'https://cipomofjapihjneruiqg.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_NPJH5k0hQF8LCJ4F9oPZ-Q_7-ADn7fl';
export const VAPID_PUBLIC_KEY = 'BH31w72x2vn8NDeHfBCEoiyaZ1bvYX_-qi5P6TJYz_U9Zk9eMCp8fHY4UzVZhXXg2kiWhiY2-fQzs3C7bDZwar4';
// Dominio usato solo dietro le quinte: si accede con nome utente e password.
export const LOGIN_DOMAIN = 'users.piega.app';
export const APP_NAME = 'Piega';
// Chiave gratuita di CARTO per la mappa scura (si chiede su carto.com/basemaps/apikey). Da settembre
// 2026 CARTO la richiede: senza, ogni tile è solo la scritta "API KEY REQUIRED". È pubblica come le
// altre qui sopra (finisce nell'indirizzo di ogni tile). Vuota: si usa OpenStreetMap, scurita.
export const CARTO_KEY = '';
