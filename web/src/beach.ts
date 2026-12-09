// "Plage" lens, computed in the browser: Open-Meteo marine (sea temperature, waves) and forecast (air temperature)
// for one coastline point per coastal delegation (beach.json, from pipeline/process/coast.py). Nothing is stored.
// The score is an absolute comfort scale (not a ranking): in winter every delegation is near 0, as it should be.
import { getJSON, type LensData, type Values } from './data';

interface BeachFile {
  points: [string, number, number, number][]; // deleg, lon, lat, coast_km
  hexes: Record<string, string>; // coastal hex -> delegation whose value it shows
}
export interface BeachDay { sst: number | null; wave: number | null; tmax: number | null }
export interface Beach {
  dates: string[];
  byDeleg: Record<string, BeachDay[]>;
  hexes: Record<string, string>;
  snapKm: { median: number; max: number }; // distance from the coastline point to the model's sea cell
}

const MARINE = 'https://marine-api.open-meteo.com/v1/marine';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
export const DAYS = 3;

async function call(url: string, pts: [number, number][], daily: string): Promise<any[]> {
  const q = new URLSearchParams({
    latitude: pts.map((p) => p[1]).join(','), longitude: pts.map((p) => p[0]).join(','),
    daily, timezone: 'Africa/Tunis', forecast_days: String(DAYS),
  });
  const r = await fetch(`${url}?${q}`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j) ? j : [j];
  if (list.length !== pts.length) throw new Error(`Open-Meteo: ${list.length} results for ${pts.length} points`);
  return list;
}
const km = (lon1: number, lat1: number, lon2: number, lat2: number) => {
  const r = Math.PI / 180;
  const h = Math.sin(((lat2 - lat1) * r) / 2) ** 2
    + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

export async function fetchBeach(): Promise<Beach> {
  const f = await getJSON<BeachFile>('beach.json');
  const pts = f.points.map(([, lon, lat]) => [lon, lat] as [number, number]);
  // sequential: the free API serves one request per visitor at a time anyway
  const sea = await call(MARINE, pts, 'sea_surface_temperature_mean,wave_height_max');
  const air = await call(FORECAST, pts, 'temperature_2m_max');
  const byDeleg: Record<string, BeachDay[]> = {};
  const snaps: number[] = [];
  f.points.forEach(([d, lon, lat], i) => {
    snaps.push(km(lon, lat, sea[i].longitude, sea[i].latitude));
    byDeleg[d] = Array.from({ length: DAYS }, (_, k) => ({
      sst: sea[i].daily.sea_surface_temperature_mean[k] ?? null,
      wave: sea[i].daily.wave_height_max[k] ?? null,
      tmax: air[i].daily.temperature_2m_max[k] ?? null,
    }));
  });
  snaps.sort((a, b) => a - b);
  return { dates: sea[0].daily.time, byDeleg, hexes: f.hexes,
    snapKm: { median: snaps[Math.floor(snaps.length / 2)], max: snaps[snaps.length - 1] } };
}

// comfort 0..1 per criterion (thresholds documented in config/metrics.yaml and docs/CIV_MAPPING.md)
const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const COMFORT = {
  sea_temperature: (t: number) => clamp((t - 18) / (24 - 18)),
  wave_height: (h: number) => clamp((2 - h) / (2 - 0.5)),
  air_temperature_max: (t: number) => (t <= 33 ? clamp((t - 20) / (27 - 20)) : clamp((40 - t) / (40 - 33))),
};
type Crit = keyof typeof COMFORT;

// 10 x weighted geometric mean of the comfort values: one criterion at 0 (cold sea, big waves) makes the day 0
export function score(d: BeachDay, weights: Record<string, number>): number | null {
  const v: Record<Crit, number | null> = { sea_temperature: d.sst, wave_height: d.wave, air_temperature_max: d.tmax };
  const ws = Object.entries(weights) as [Crit, number][];
  if (ws.some(([c]) => v[c] == null)) return null;
  const wsum = ws.reduce((a, [, w]) => a + w, 0);
  return 10 * ws.reduce((a, [c, w]) => a * COMFORT[c](v[c]!) ** (w / wsum), 1);
}

export function beachLens(b: Beach, day: number, weights: Record<string, number>): LensData {
  const sc: Values = {}, sst: Values = {}, wave: Values = {}, tmax: Values = {};
  for (const [d, days] of Object.entries(b.byDeleg)) {
    const x = days[day];
    sc[d] = score(x, weights);
    sst[d] = x.sst;
    wave[d] = x.wave;
    tmax[d] = x.tmax;
  }
  const toHex = (v: Values): Values => Object.fromEntries(Object.entries(b.hexes).map(([h, d]) => [h, v[d] ?? null]));
  return {
    id: 'beach', kind: 'lens',
    levels: {
      admin2: { score: sc, metrics: { sea_temperature: sst, wave_height: wave, air_temperature_max: tmax } },
      h3: { score: toHex(sc), metrics: { sea_temperature: toHex(sst), wave_height: toHex(wave), air_temperature_max: toHex(tmax) } },
    },
  };
}
