// Types and loaders for the static assets written by pipeline/build/web.py
export type Level = 'h3' | 'admin2';
export type I18n = { fr: string; ar: string; en: string };
export type Values = Record<string, number | null>;

export interface MetricLevelMeta {
  source_id: string;
  method: string;
  estimated: boolean;
  from_level?: Level | 'admin1' | null;
  year: number | null;
}
export interface MetricMeta {
  label: I18n;
  unit: string;
  pct: boolean;
  period: string | I18n; // plain string when language-neutral (e.g. "RGPH 2024")
  scale: 'percentile' | 'linear' | 'log';
  higher_is_better: boolean;
  levels: Partial<Record<Level, MetricLevelMeta>>;
  live?: boolean; // fetched by the browser (Open-Meteo), no data in the repository
}
export interface LensDef {
  id: string;
  label: I18n;
  icon: string;
  weights: Record<string, number>;
  available: string[];
  missing: string[];
  hold_until_phase?: number | null;
  live?: boolean; // computed in the browser (see beach.ts)
  client?: boolean; // weights set by the visitor (see livability.ts)
}
export interface ViewDef {
  id: string;
  label: I18n;
  icon: string;
  metrics: string[];
}
export interface Index {
  generated: string;
  levels: Level[];
  lenses: LensDef[];
  views: ViewDef[];
  metrics: Record<string, MetricMeta>;
  terrain: Record<string, I18n>;
  census_total_2024: number;
  planned: Record<string, { label: I18n; phase: number }>;
}
export interface LensLevelData {
  score?: Values;
  metrics: Record<string, Values>;
  terrain?: Record<string, string | null>;
}
export interface LensData {
  id: string;
  kind: 'lens' | 'view';
  levels: Record<Level, LensLevelData>;
}
export interface Hexes {
  res: number;
  delegations: string[];
  sparse_rule: { min_pop: number; min_land_km2: number };
  cells: [string, number, string | null, number][];
}
// live/fires.json (pipeline/fetch/live_firms.py, daily GitHub Action)
export interface Fires {
  generated: string;
  window: [string, string];
  fires: [number, number, string, string, 'l' | 'n' | 'h', number | null, string, 0 | 1][]; // lon, lat, utc, sat, conf, frp, deleg, fixed
}
// markers.json (see pipeline/build/web.py build_markers)
export interface Markers {
  wonders: [string, string, string | null, number, number, string][];
  sites: [string, 'h' | 'r', string, string | null, number, number, number, string][];
  births: [string, number, number, string, [string, string, string | null, number | null, number | null][]][];
  places: [string, string, 'city' | 'town', number, number, string][];
  resources: ['mine' | 'energy' | 'phosphate', string | null, number, number, string, string][];
  capitals: [string, string, string | null, number, number, string][]; // gov, fr, ar, lon, lat, deleg
}
export interface Source {
  name: string;
  url: string;
  license: string | null;
  citation: string | null;
  accessed: string | null;
  notes: string | null;
}
export interface Provenance {
  generated: string;
  sources: Record<string, Source>;
}

const base = `${import.meta.env.BASE_URL}data/`;

export async function getJSON<T>(path: string): Promise<T> {
  const r = await fetch(base + path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

// lens files store value arrays aligned on hexes.json (`delegations` for admin2, `cells` for h3): see build/web.py
type Col = (number | null)[];
interface LensFile {
  id: string;
  kind: 'lens' | 'view';
  levels: Record<Level, { score?: Col; metrics: Record<string, Col>; terrain?: (string | null)[] }>;
}
let unitOrder: Record<Level, string[]> | null = null;
export const setUnitOrder = (o: Record<Level, string[]>) => { unitOrder = o; };

function expand<T>(arr: T[], ids: string[], what: string): Record<string, T> {
  if (arr.length !== ids.length) throw new Error(`${what}: ${arr.length} values for ${ids.length} units`);
  const out: Record<string, T> = {};
  ids.forEach((id, i) => { out[id] = arr[i]; });
  return out;
}
const lensCache = new Map<string, Promise<LensData>>();
export function getLens(id: string): Promise<LensData> {
  if (!lensCache.has(id)) {
    lensCache.set(id, getJSON<LensFile>(`lenses/${id}.json`).then((f) => {
      const levels = {} as LensData['levels'];
      for (const lv of Object.keys(f.levels) as Level[]) {
        const x = f.levels[lv], ids = unitOrder![lv], w = `${id}/${lv}`;
        levels[lv] = {
          score: x.score?.length ? expand(x.score, ids, `${w}/score`) : {},
          metrics: Object.fromEntries(Object.entries(x.metrics).map(([m, a]) => [m, expand(a, ids, `${w}/${m}`)])),
          ...(x.terrain ? { terrain: expand(x.terrain, ids, `${w}/terrain`) } : {}),
        };
      }
      return { id: f.id, kind: f.kind, levels };
    }));
  }
  return lensCache.get(id)!;
}
