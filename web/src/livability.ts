// "Où vivre" lens: the visitor sets how much each criterion matters (0-3); the score is computed in the browser.
// Each criterion becomes a 0-10 component exactly like the pipeline's lens components (pipeline/build/web.py
// `component`: percentile rank, or linear/log anchored at 0 and capped at the 99th percentile, per the metric's
// `scale` in config/metrics.yaml), then a weighted mean. Relative score: it ranks the 264 delegations.
// Data: explorer.json (indicators + culture lens score) and beach.json (coastal delegations, COD-AB coastline).
import { getJSON, type Index, type LensData, type Values } from './data';
import type { ExplorerData } from './explorer';
import { t } from './i18n';

export const COASTAL = 'coastal';
export const CULTURE = 'score:culture';
export interface Criterion {
  id: string;
  icon: string;
  key: string; // explorer.json column, or COASTAL
  better: 'high' | 'low'; // direction for this criterion (not the metric's map ramp)
  signed?: boolean; // -3..3: the visitor chooses the direction (city <-> quiet)
  def: number; // default weight
}
// default weights: services and water first; internet off by default because a few delegations have no
// measurement (a criterion with a missing value leaves that delegation without a score)
export const CRITERIA: Criterion[] = [
  { id: 'water', icon: '🚰', key: 'water_access', better: 'high', def: 2 },
  { id: 'sewage', icon: '🚿', key: 'sewage_access', better: 'high', def: 1 },
  { id: 'hospital', icon: '🏥', key: 'dist_hospital', better: 'low', def: 2 },
  { id: 'pharmacy', icon: '💊', key: 'dist_pharmacy', better: 'low', def: 1 },
  { id: 'jobs', icon: '💼', key: 'unemployment_rate', better: 'low', def: 1 },
  { id: 'net_fixed', icon: '🌐', key: 'internet_fixed_mbps', better: 'high', def: 0 },
  { id: 'net_mobile', icon: '📶', key: 'internet_mobile_mbps', better: 'high', def: 0 },
  { id: 'summer', icon: '☀️', key: 'temp_max_warmest_month', better: 'low', def: 1 },
  { id: 'winter', icon: '🧣', key: 'temp_min_coldest_month', better: 'high', def: 0 },
  { id: 'green', icon: '🌳', key: 'tree_share', better: 'high', def: 1 },
  { id: 'sea', icon: '🏖️', key: COASTAL, better: 'high', def: 1 },
  { id: 'culture', icon: '🎭', key: CULTURE, better: 'high', def: 1 },
  { id: 'city', icon: '🏙️', key: 'population_density', better: 'high', signed: true, def: 0 },
];
export type Weights = Record<string, number>;
const STORE = 'tunisiaciv.livability';

export function loadWeights(): Weights {
  const w: Weights = Object.fromEntries(CRITERIA.map((c) => [c.id, c.def]));
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    for (const c of CRITERIA) {
      const v = saved[c.id];
      if (Number.isInteger(v) && v <= 3 && v >= (c.signed ? -3 : 0)) w[c.id] = v;
    }
  } catch { /* private mode or bad JSON: defaults */ }
  return w;
}
export const saveWeights = (w: Weights) => { try { localStorage.setItem(STORE, JSON.stringify(w)); } catch { /* ignore */ } };
export const defaultWeights = (): Weights => Object.fromEntries(CRITERIA.map((c) => [c.id, c.def]));

// ---------------------------------------------------------------- components (same rules as the pipeline)
function percentile(v: (number | null)[], high: boolean): (number | null)[] {
  const present = v.filter((x): x is number => x != null).sort((a, b) => a - b);
  const n = present.length;
  const rank = (x: number) => { // average rank (1-based) of ties, as pandas rank(method="average")
    let lo = 0, hi = n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (present[m] < x) lo = m + 1; else hi = m; }
    let up = lo;
    while (up < n && present[up] === x) up++;
    return (lo + 1 + up) / 2;
  };
  return v.map((x) => (x == null ? null : (high ? rank(x) / n : 1 - rank(x) / n + 1 / n) * 10));
}
function quantile(sorted: number[], q: number): number { // linear interpolation, as pandas
  const p = (sorted.length - 1) * q, i = Math.floor(p);
  return i + 1 < sorted.length ? sorted[i] + (sorted[i + 1] - sorted[i]) * (p - i) : sorted[i];
}
function component(v: (number | null)[], scale: string, high: boolean): (number | null)[] {
  if (scale !== 'linear' && scale !== 'log') return percentile(v, high);
  const x = v.map((a) => (a == null ? null : scale === 'log' ? Math.log1p(Math.max(a, 0)) : Math.max(a, 0)));
  const s = x.filter((a): a is number => a != null).sort((a, b) => a - b);
  const cap = quantile(s, 0.99) || s[s.length - 1];
  return x.map((a) => {
    if (a == null) return null;
    const c = cap ? Math.min(a / cap, 1) * 10 : 0;
    return high ? c : 10 - c;
  });
}

export interface Livability {
  units: string[];
  raw: Record<string, (number | null)[]>; // criterion key -> value per delegation
  comp: Record<string, { high: (number | null)[]; low: (number | null)[] }>;
}
let cache: Promise<Livability> | null = null;
export function loadLivability(index: Index): Promise<Livability> {
  cache ??= Promise.all([
    getJSON<ExplorerData>('explorer.json'),
    getJSON<{ points: [string, number, number, number][] }>('beach.json'),
  ]).then(([ex, beach]) => {
    const coastal = new Set(beach.points.map((p) => p[0]));
    const raw: Livability['raw'] = {}, comp: Livability['comp'] = {};
    for (const c of CRITERIA) {
      const col = c.key === COASTAL ? ex.units.map((u) => (coastal.has(u) ? 1 : 0))
        : c.key === CULTURE ? ex.scores.culture : ex.metrics[c.key];
      if (!col) throw new Error(`livability: no data for ${c.key}`);
      raw[c.key] = col;
      // binary and 0-10 scores are used as they are; indicators follow their metrics.yaml scale
      const direct = (h: boolean) => col.map((x) => (x == null ? null : c.key === COASTAL ? x * 10 : x)).map((x) => (x == null ? null : h ? x : 10 - x));
      const scale = index.metrics[c.key]?.scale ?? 'percentile';
      comp[c.key] = c.key === COASTAL || c.key === CULTURE
        ? { high: direct(true), low: direct(false) }
        : { high: component(col, scale, true), low: component(col, scale, false) };
    }
    return { units: ex.units, raw, comp };
  });
  return cache;
}

/** Score per delegation; null when a criterion in use has no value there (never a partial score). */
export function livabilityLens(lv: Livability, w: Weights, hexDeleg: Record<string, string>): LensData {
  const active = CRITERIA.filter((c) => w[c.id] !== 0);
  const score: Values = {}, metrics: Record<string, Values> = {};
  for (const c of active) metrics[c.key] = {};
  const wsum = active.reduce((a, c) => a + Math.abs(w[c.id]), 0);
  lv.units.forEach((u, i) => {
    let s = 0, ok = active.length > 0;
    for (const c of active) {
      const high = (c.better === 'high') === (w[c.id] > 0);
      const v = lv.comp[c.key][high ? 'high' : 'low'][i];
      metrics[c.key][u] = lv.raw[c.key][i];
      if (v == null) ok = false; else s += v * Math.abs(w[c.id]);
    }
    score[u] = ok ? s / wsum : null;
  });
  const toHex = (v: Values): Values => Object.fromEntries(Object.entries(hexDeleg).map(([h, d]) => [h, v[d] ?? null]));
  return {
    id: 'livability', kind: 'lens',
    levels: {
      admin2: { score, metrics },
      h3: { score: toHex(score), metrics: Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, toHex(v)])) },
    },
  };
}

/** Text shown next to a slider: ignored / ●●○ / quiet ●● … */
export function weightText(c: Criterion, v: number): string {
  if (v === 0) return c.signed ? t('liv_any') : t('liv_off');
  const dots = '●'.repeat(Math.abs(v)) + '○'.repeat(3 - Math.abs(v));
  return c.signed ? `${v > 0 ? t('liv_busy') : t('liv_calm')} ${dots}` : dots;
}
