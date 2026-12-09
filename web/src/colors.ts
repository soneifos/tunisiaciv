// Palettes validated with the dataviz validator (ordinal check) against the fog surface FOG. Against the
// night-blue land LAND (2026-12-09 theme) the dark ends fall below 2:1, so the country is outlined in gold
// (main.ts 'outline-line'): units never touch the dark land directly.
// Sequential = one hue, light -> dark. Terrain = semantic physical-map colours; with 10 classes no
// palette can pass all-pairs CVD separation, so every terrain also carries a glyph + text label.
export const FOG = '#7a6e55';
export const LAND = '#1f2c39'; // land around and under the units (neighbours, filtered-out units)
export const NO_DATA = '#d9d2c3';
export const INK = '#3b2a17';
// sea by depth (Natural Earth bands): shelf, then deeper than 200, 1000, 2000, 3000, 4000 m
export const SEA = ['#235d8c', '#1d527e', '#184870', '#143e62', '#113555', '#0d2a47'];
export const SEA_GLOW = '#9fd0f2';

export const RAMPS: Record<string, string[]> = {
  food: ['#f2f0c8', '#cfe08a', '#93bd52', '#5a8f2e', '#2c5a16'],
  production: ['#f6e8cc', '#e6bf7c', '#cc8a45', '#9a5a2a', '#5e3216'],
  gold: ['#f8f0c6', '#ecd57a', '#d6ae2e', '#a37c12', '#674c08'],
  water: ['#eef3f6', '#b3d2e6', '#6aa3cf', '#3270a8', '#183f70'],
  population: ['#f6ecf3', '#d9b4cf', '#ad7cab', '#784b81', '#452752'],
  terrain: ['#f4ead2', '#d8c08e', '#b08f5a', '#7d6142', '#4a3828'],
  science: ['#eef0f8', '#bcc3e6', '#8590cf', '#5559a8', '#2e2d6e'],
  culture: ['#f9eef2', '#ecbfd2', '#d987ad', '#b0507f', '#6e2450'],
  faith: ['#eef6f4', '#b9dcd4', '#7cbcae', '#418d7f', '#1c574c'],
  amenities: ['#fdeeee', '#f4bdb7', '#e58377', '#c04f44', '#7e2620'],
  // neutral grey-green: no colour associated with a party or camp
  civic: ['#e8e8dc', '#b6bcaa', '#868f7f', '#586256', '#30382f'],
  beach: ['#f4ead2', '#d6e6cf', '#94cfc4', '#3fa3b0', '#1d6684'], // sand -> turquoise sea
  livability: ['#fbefe0', '#f2c69a', '#df8f5a', '#b2552f', '#6e2a17'], // henna
};
// metric -> ramp for raw-metric views
export const METRIC_RAMP: Record<string, string> = {
  sea_temperature: 'beach',
  wave_height: 'water',
  air_temperature_max: 'production',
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
  industrial_area: 'production',
  schools_per_1000: 'science',
  bac_pass_rate: 'science',
  internet_fixed_mbps: 'science',
  internet_mobile_mbps: 'science',
  heritage_sites: 'culture',
  protected_monuments: 'culture',
  museums_theatres: 'culture',
  hotels: 'culture',
  places_of_worship_density: 'faith',
  historic_religious_sites: 'faith',
  dist_hospital: 'amenities',
  dist_pharmacy: 'amenities',
  water_access: 'water',
  electricity_access: 'amenities',
  sewage_access: 'amenities',
  higher_education_share: 'science',
  household_wealth_index: 'gold',
  poverty_rate: 'gold',
  olive_production: 'food',
  citrus_production: 'food',
  irrigated_area: 'water',
  unemployment_rate: 'production',
  unemployment_rate_women: 'production',
  unemployment_rate_men: 'production',
  employment_rate: 'production',
  participation_rate: 'production',
  participation_rate_women: 'production',
  illiteracy_rate: 'science',
  illiteracy_rate_women: 'science',
  household_internet_access: 'science',
  household_computer: 'science',
};
// metrics where a lower value is better: their ramp is reversed so dark = better everywhere
export const REVERSED = new Set(['dist_hospital', 'dist_pharmacy', 'poverty_rate', 'wave_height', 'unemployment_rate',
  'unemployment_rate_women', 'unemployment_rate_men', 'illiteracy_rate', 'illiteracy_rate_women']);
export function rampFor(lensOrView: string, metric: string | null): string[] {
  if (metric && METRIC_RAMP[metric]) {
    const r = RAMPS[METRIC_RAMP[metric]];
    return REVERSED.has(metric) ? [...r].reverse() : r;
  }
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
