// Palettes validated with the dataviz validator (ordinal check) against the fog surface FOG.
// Sequential = one hue, light -> dark. Terrain = semantic physical-map colours; with 10 classes no
// palette can pass all-pairs CVD separation, so every terrain also carries a glyph + text label.
export const FOG = '#7a6e55';
export const NO_DATA = '#d9d2c3';
export const INK = '#3b2a17';

export const RAMPS: Record<string, string[]> = {
  food: ['#f2f0c8', '#cfe08a', '#93bd52', '#5a8f2e', '#2c5a16'],
  production: ['#f6e8cc', '#e6bf7c', '#cc8a45', '#9a5a2a', '#5e3216'],
  gold: ['#f8f0c6', '#ecd57a', '#d6ae2e', '#a37c12', '#674c08'],
  water: ['#eef3f6', '#b3d2e6', '#6aa3cf', '#3270a8', '#183f70'],
  population: ['#f6ecf3', '#d9b4cf', '#ad7cab', '#784b81', '#452752'],
  terrain: ['#f4ead2', '#d8c08e', '#b08f5a', '#7d6142', '#4a3828'],
};
// metric -> ramp for raw-metric views
export const METRIC_RAMP: Record<string, string> = {
  rainfall_annual: 'water',
  temp_mean_annual: 'production',
  temp_max_warmest_month: 'production',
  temp_min_coldest_month: 'production',
  population: 'population',
  population_density: 'population',
  tree_share: 'food',
  cropland_share: 'food',
  builtup_share: 'production',
  bare_share: 'gold',
  nightlights_radiance: 'gold',
};
export function rampFor(lensOrView: string, metric: string | null): string[] {
  if (metric && METRIC_RAMP[metric]) return RAMPS[METRIC_RAMP[metric]];
  return RAMPS[lensOrView] ?? RAMPS.terrain;
}

export const TERRAIN_STYLE: Record<string, { color: string; glyph: string }> = {
  lake: { color: '#1f5f99', glyph: '💧' },
  coast: { color: '#57c2d4', glyph: '🌊' },
  salt_flat: { color: '#ece8df', glyph: '🧂' },
  oasis: { color: '#0f9c8a', glyph: '🌴' },
  mountains: { color: '#5a4536', glyph: '⛰️' },
  forest: { color: '#1f5a26', glyph: '🌲' },
  desert: { color: '#f5d08a', glyph: '🏜️' },
  hills: { color: '#b06a35', glyph: '🌄' },
  grassland: { color: '#76c043', glyph: '🌿' },
  plains: { color: '#d0a640', glyph: '🌾' },
};
