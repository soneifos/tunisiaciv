import { t } from './i18n';

// Live weather for the 24 governorate seats, fetched by the browser from Open-Meteo (no key, CORS ok,
// CC BY 4.0). One request for all seats; nothing is cached in the repository. On failure: no data shown.

export interface Weather {
  time: string; // local time of the "current" values, ISO without zone
  temp: number | null;
  code: number | null;
  wind: number | null; // km/h
  isDay: boolean;
  days: { date: string; code: number | null; tmin: number | null; tmax: number | null; rain: number | null }[];
}

const API = 'https://api.open-meteo.com/v1/forecast';

export async function fetchWeather(points: [number, number][]): Promise<Weather[]> {
  const q = new URLSearchParams({
    latitude: points.map((p) => p[1]).join(','),
    longitude: points.map((p) => p[0]).join(','),
    current: 'temperature_2m,weather_code,wind_speed_10m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum',
    timezone: 'auto',
    forecast_days: '3',
  });
  const r = await fetch(`${API}?${q}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j) ? j : [j]; // one object per location when several are requested
  if (list.length !== points.length) throw new Error(`Open-Meteo: ${list.length} results for ${points.length} points`);
  return list.map((o) => ({
    time: o.current.time,
    temp: o.current.temperature_2m,
    code: o.current.weather_code,
    wind: o.current.wind_speed_10m,
    isDay: o.current.is_day === 1,
    days: (o.daily.time as string[]).map((date, k) => ({
      date,
      code: o.daily.weather_code[k],
      tmin: o.daily.temperature_2m_min[k],
      tmax: o.daily.temperature_2m_max[k],
      rain: o.daily.precipitation_sum[k],
    })),
  }));
}

// WMO weather interpretation codes, as documented by Open-Meteo
const WMO: [number[], string, Parameters<typeof t>[0]][] = [
  [[0], '☀️', 'wmo_0'],
  [[1], '🌤️', 'wmo_1'],
  [[2], '⛅', 'wmo_2'],
  [[3], '☁️', 'wmo_3'],
  [[45, 48], '🌫️', 'wmo_fog'],
  [[51, 53, 55, 56, 57], '🌦️', 'wmo_drizzle'],
  [[61, 63, 65, 66, 67], '🌧️', 'wmo_rain'],
  [[71, 73, 75, 77, 85, 86], '🌨️', 'wmo_snow'],
  [[80, 81, 82], '🌦️', 'wmo_showers'],
  [[95, 96, 99], '⛈️', 'wmo_storm'],
];
export function describe(code: number | null, isDay = true): { icon: string; text: string } {
  const w = WMO.find(([cs]) => code != null && cs.includes(code));
  if (!w) return { icon: '❔', text: t('unknown') };
  const night = !isDay && code != null && code <= 1;
  return { icon: night ? '🌙' : w[1], text: t(w[2]) };
}

// Air quality at the same seats: Open-Meteo air-quality API, CAMS European model (~10 km grid, covers Tunisia).
// Modelled estimates, not station measurements. One request; on failure: no data shown.
export interface Air {
  time: string;
  aqi: number | null; // European AQI (EEA), 0-100+
  pm25: number | null;
  pm10: number | null;
  dust: number | null; // µg/m³
  aqiMax24: number | null; // highest hourly AQI forecast in the next 24 h
}
export async function fetchAir(points: [number, number][]): Promise<Air[]> {
  const q = new URLSearchParams({
    latitude: points.map((p) => p[1]).join(','),
    longitude: points.map((p) => p[0]).join(','),
    current: 'european_aqi,pm2_5,pm10,dust',
    hourly: 'european_aqi',
    timezone: 'Africa/Tunis',
    forecast_days: '2',
  });
  const r = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Open-Meteo air quality HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j) ? j : [j];
  if (list.length !== points.length) throw new Error(`Open-Meteo: ${list.length} results for ${points.length} points`);
  return list.map((o) => {
    const t0 = o.hourly.time.indexOf(o.current.time.slice(0, 13) + ':00');
    const next = (o.hourly.european_aqi as (number | null)[]).slice(t0 < 0 ? 0 : t0, (t0 < 0 ? 0 : t0) + 24)
      .filter((v): v is number => v != null);
    return { time: o.current.time, aqi: o.current.european_aqi, pm25: o.current.pm2_5, pm10: o.current.pm10,
      dust: o.current.dust, aqiMax24: next.length ? Math.max(...next) : null };
  });
}
// EEA European Air Quality Index bands (Open-Meteo scale: 20 points per band) and the EEA colours
const AQI_BANDS: [number, Parameters<typeof t>[0], string][] = [
  [20, 'aqi_0', '#50f0e6'], [40, 'aqi_1', '#50ccaa'], [60, 'aqi_2', '#f0e641'],
  [80, 'aqi_3', '#ff5050'], [100, 'aqi_4', '#960032'], [Infinity, 'aqi_5', '#7d2181'],
];
export function aqiBand(aqi: number | null): { text: string; color: string } {
  if (aqi == null) return { text: t('unknown'), color: '#b9b2a0' };
  const b = AQI_BANDS.find(([max]) => aqi <= max)!;
  return { text: t(b[1]), color: b[2] };
}
