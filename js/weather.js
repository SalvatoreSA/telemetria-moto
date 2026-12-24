// Che tempo faceva a metà del giro: Open-Meteo (dati gratuiti, CC BY 4.0). Si chiede una volta sola, dal
// telefono di chi ha fatto il giro, con la posizione arrotondata a un decimo di grado (una decina di km), e si
// salva nel giro: { t gradi, c codice WMO, w vento km/h, p pioggia mm, at ora }.
import { $t } from './i18n.js';
export const WEATHER_CREDIT = '<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>';
const SKY = [[0, $t('sereno')], [2, $t('poco nuvoloso')], [3, $t('coperto')], [48, $t('nebbia')], [57, $t('pioviggine')], [67, $t('pioggia')], [77, $t('neve')], [82, $t('rovesci')], [86, $t('rovesci di neve')], [99, $t('temporale')]];
export const skyText = c => (SKY.find(s => c <= s[0]) || SKY[0])[1];
export const weatherText = w => `${Math.round(w.t)} °C, ${skyText(w.c)}${w.w >= 25 ? $t`, vento ${Math.round(w.w)} km/h` : ''}`;

export async function fetchWeather({ started_at, duration_s, start_lat, start_lon }) {
  if (start_lat == null) return null;
  const mid = new Date(Date.parse(started_at) + (duration_s || 0) * 500), day = mid.toISOString().slice(0, 10), old = Date.now() - mid > 85 * 864e5, r1 = v => Math.round(v * 10) / 10;
  const r = await fetch(`https://${old ? 'archive-api.open-meteo.com/v1/archive' : 'api.open-meteo.com/v1/forecast'}?latitude=${r1(start_lat)}&longitude=${r1(start_lon)}&hourly=temperature_2m,weather_code,wind_speed_10m,precipitation&start_date=${day}&end_date=${day}&timezone=GMT`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const h = (await r.json()).hourly, k = mid.getUTCHours(), t = h?.temperature_2m?.[k];
  if (t == null || h.weather_code?.[k] == null) return null;
  return { t: r1(t), c: h.weather_code[k], w: Math.round(h.wind_speed_10m?.[k] || 0), p: r1(h.precipitation?.[k] || 0), at: day + 'T' + String(k).padStart(2, '0') };
}
