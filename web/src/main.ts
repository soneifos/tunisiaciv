import { AttributionControl, Map as MLMap, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type MapGeoJSONFeature } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { cellToBoundary, cellToLatLng } from 'h3-js';
import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Polygon, Point } from 'geojson';
import { INK, LAND, NO_DATA, RAMPS, REVERSED, SEA, SEA_GLOW, TERRAIN_STYLE, rampFor } from './colors';
import {
  getJSON, getLens, setUnitOrder, type Hexes, type I18n, type Index, type Fires, type LensData, type Level, type Markers, type Provenance, type Values,
} from './data';
import { beachLens, COMFORT, DAYS, fetchBeach, type Beach } from './beach';
import { aqiBand, describe, fetchAir, fetchWeather, type Air, type Weather } from './weather';
import { closeExplorer, explorerData, explorerOpen, highlight as exHighlight, openExplorer, type ExplorerCtx } from './explorer';
import { ADVISORS, advisorFor, renderAdvisors } from './advisors';
import { L, LANGS, lang, locale, setLang, t, unit } from './i18n';
import { COASTAL, CRITERIA, CULTURE, defaultWeights, livabilityLens, loadLivability, loadWeights, saveWeights, weightText } from './livability';
import { readUrl, writeUrl } from './urlstate';
import { setupSearch, type Entry } from './search';
import { drawHistogram } from './histogram';
import { download, grab, mapPNG } from './share';
import { TEXTURED, terrainTexture, textureURL } from './textures';
import { BANNER_YIELDS, TOP_QUARTER, bannerImage, govStats, type GovStats } from './banners';
import './style.css';

setWorkerUrl(workerUrl);

type DelegProps = { id: string; gov: string; name_fr: string; name_ar: string; gov_fr: string; gov_ar: string };

const state = { level: 'h3' as Level, active: 'terrain', metric: 'terrain', day: 0 };
const SRC: Record<Level, string> = { h3: 'hex', admin2: 'deleg' };
const FILL: Record<Level, string> = { h3: 'hex-fill', admin2: 'deleg-fill' };
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const nf = (d: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: d });
document.documentElement.lang = lang;
const rtl = lang === 'ar';
// phones: compact bar, legend folded at the bottom, no hover tooltips on touch screens
const narrow = () => matchMedia('(max-width: 760px)').matches;
const noHover = matchMedia('(hover: none)').matches;
let legendOpen = !narrow();
document.documentElement.dir = rtl ? 'rtl' : 'ltr';
// names: the current language's script first (Arabic in AR, French otherwise)
const nm = (fr: string, ar: string | null | undefined) => (lang === 'ar' && ar ? ar : fr);

let index: Index;
let prov: Provenance;
let deleg: Record<string, DelegProps> = {};
let delegGeom: Record<string, Feature<Polygon>> = {};
let hexDeleg: Record<string, string> = {};
let hexTerrain: Record<string, string | null> = {};
let hexSparse: Record<string, boolean> = {};
let sparseRule = { min_pop: 100, min_land_km2: 1 };
let markers: Markers;
let ids: Record<Level, string[]> = { h3: [], admin2: [] };
// marker groups shown on the map (toggled in the legend)
const MARKER_GROUPS = {
  wonders: { label: t('mg_wonders'), layers: ['wonders'], on: true },
  sites: { label: t('mg_sites'), layers: ['sites'], on: true },
  people: { label: t('mg_people'), layers: ['births'], on: false },
  resources: { label: t('mg_resources'), layers: ['resources'], on: true },
  places: { label: t('mg_places'), layers: ['places-city', 'places-town', 'seats'], on: true },
  weather: { label: t('mg_weather'), layers: ['weather'], on: true },
  air: { label: t('mg_air'), layers: ['air'], on: true },
  fires: { label: t('mg_fires'), layers: ['fires'], on: true },
  roads: { label: t('mg_roads'), layers: ['roads-casing', 'roads'], on: true },
  rail: { label: t('mg_rail'), layers: ['rail', 'rail-ties', 'light-rail', 'stations'], on: true },
  govnames: { label: t('mg_govnames'), layers: ['gov-names'], on: true },
};
let fires: Fires = { generated: '', window: ['', ''], fires: [] };
let weather: Weather[] = [];
let air: Air[] = [];
// clickable marker layers (governorate names, roads and rail lines are painted on the map, not clickable)
const PAINTED = new Set(['gov-names', 'roads-casing', 'roads', 'rail', 'rail-ties', 'light-rail']);
const MARKER_LAYERS = Object.values(MARKER_GROUPS).flatMap((g) => g.layers).filter((l) => !PAINTED.has(l));
// main roads, railways and stations (geo/transport.json, pipeline/build/transport.py); empty if the file is missing
type Transport = { lines: FeatureCollection; stations: [string | null, string | null, number, number, string | null][] };
let transport: Transport = { lines: { type: 'FeatureCollection', features: [] }, stations: [] };
let current: { data: LensData; values: Values | null; classMode: boolean } | null = null;
let selected: string | null = null; // unit whose card is open (kept in the URL)
let legendScale: { ramp: string[]; ticks: string[] } | null = null; // for the PNG caption
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ formatting
function fmt(metric: string, v: number | null | undefined, withUnit = true): string {
  if (v === null || v === undefined || Number.isNaN(v)) return t('no_data');
  if (metric === COASTAL) return v ? t('yes') : t('no');
  if (metric === CULTURE) return withUnit ? outOf10(v) : nf(1).format(v);
  const m = index.metrics[metric];
  if (!m) return nf(2).format(v);
  if (m.pct) return `${nf(v < 0.1 ? 1 : 0).format(v * 100)}${withUnit ? ' %' : ''}`;
  const digits = Math.abs(v) >= 100 ? 0 : 1;
  return withUnit ? `${nf(digits).format(v)} ${unit(m.unit)}` : nf(digits).format(v);
}
// "7,5 / 10" isolated left-to-right (U+2066 … U+2069), else Arabic text shows "10 / 7,5"
const outOf10 = (v: number) => `\u2066${nf(1).format(v)} / 10\u2069`;
const label = (metric: string) =>
  metric === 'score' ? t('score') : metric === 'terrain' ? t('terrain_type') : metric === COASTAL ? t('liv_coastal_m')
    : metric === CULTURE ? t('score_of', { l: L(defOf('culture').label) })
    : index.metrics[metric] ? L(index.metrics[metric].label) : index.planned[metric] ? L(index.planned[metric].label) : metric;
const planned = (metric: string) => `${label(metric)} (phase ${index.planned[metric]?.phase ?? '?'})`;
const sourceName = (sid: string) => prov.sources[sid]?.name ?? sid;
const defOf = (id: string) => index.lenses.find((l) => l.id === id) ?? index.views.find((v) => v.id === id)!;
const isLens = (id: string) => index.lenses.some((l) => l.id === id);
const isLive = (id: string) => index.lenses.some((l) => l.id === id && l.live);
const isClient = (id: string) => index.lenses.some((l) => l.id === id && l.client);
// "Où vivre": weights chosen by the visitor (livability.ts), kept in localStorage
const livW = loadWeights();
// live "Plage" lens: fetched once per page, on first use; on failure every value stays null (nothing invented)
let beach: Promise<Beach | null> | null = null;
let beachError = '';
let beachData: Beach | null = null;
const inland = (id: string, lvl: Level) => !!beachData && !(id in (lvl === 'h3' ? beachData.hexes : beachData.byDeleg));
async function liveLens(id: string): Promise<LensData> {
  if (!beach) {
    $('#legend').innerHTML = `<p class="note">${t('loading_forecast')}</p>`;
    beach = fetchBeach().catch((err) => { console.warn('beach forecast unavailable:', err); beachError = String(err); return null; });
  }
  const b = (beachData = await beach);
  if (!b) return { id, kind: 'lens', levels: { admin2: { score: {}, metrics: {} }, h3: { score: {}, metrics: {} } } };
  return beachLens(b, state.day, index.lenses.find((l) => l.id === id)!.weights);
}

// ------------------------------------------------------------------ map setup
const TUNISIA: [[number, number], [number, number]] = [[7.4, 30.1], [11.7, 37.6]];
const map = new MLMap({
  container: 'map',
  style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': SEA[0] } }] },
  bounds: TUNISIA,
  maxBounds: [[2.5, 26.5], [17, 41]], // extent of geo/context.json (pipeline/build/context.py)
  // the legend sits on the inline-end side (right, or left in Arabic); the card and attribution on the other one
  fitBoundsOptions: { padding: narrow() ? 20 : { top: 60, bottom: 70, [rtl ? 'right' : 'left']: 170, [rtl ? 'left' : 'right']: 340 } },
  attributionControl: false,
  dragRotate: false,
});
// attribution under the top bar on the inline-end side: the dock, legend and minimap hold the bottom corners
map.addControl(new AttributionControl({ compact: true, customAttribution: t('attribution') }), rtl ? 'top-left' : 'top-right');
if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = map; // for screenshot scripts

function glyphImage(emoji: string): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.font = '34px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, 24, 27);
  return ctx.getImageData(0, 0, 48, 48);
}
// round parchment badge with an emoji, for point markers
function badgeImage(emoji: string, ring: string): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = 52;
  const ctx = c.getContext('2d')!;
  ctx.beginPath();
  ctx.arc(26, 26, 22, 0, Math.PI * 2);
  ctx.fillStyle = '#f6ecd0';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = ring;
  ctx.stroke();
  ctx.font = '26px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, 26, 28);
  return ctx.getImageData(0, 0, 52, 52);
}
// city label "Tunis · تونس" drawn on a canvas (no glyph server needed; the browser shapes Arabic)
function labelImage(fr: string, ar: string, big: boolean): ImageData {
  const r = 2, pad = 4;
  const f1 = `${big ? 'bold 14px' : '12px'} Palatino, "Book Antiqua", Georgia, serif`;
  const f2 = `${big ? '14px' : '12px'} "Geeza Pro", "Noto Naskh Arabic", serif`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const sep = ar && ar !== fr ? '  ' : '';
  ctx.font = f1;
  const w1 = ctx.measureText(fr + sep).width;
  ctx.font = f2;
  const w2 = sep ? ctx.measureText(ar).width : 0;
  const h = big ? 22 : 19;
  c.width = Math.ceil((w1 + w2 + pad * 2) * r);
  c.height = h * r;
  ctx.scale(r, r);
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const draw = (t: string, x: number, font: string) => {
    ctx.font = font;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(246, 236, 208, 0.92)';
    ctx.strokeText(t, x, h / 2);
    ctx.fillStyle = INK;
    ctx.fillText(t, x, h / 2);
  };
  draw(fr, pad, f1);
  if (sep) draw(ar, pad + w1, f2);
  return ctx.getImageData(0, 0, c.width, c.height);
}
// weather badge "☀️ 23°" (parchment pill)
function weatherImage(icon: string, temp: number | null): ImageData {
  const r = 2, h = 22;
  const t = temp == null ? '–' : `${Math.round(temp)}°`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const fe = '15px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  const ft = 'bold 13px Palatino, "Book Antiqua", Georgia, serif';
  ctx.font = fe;
  const we = ctx.measureText(icon).width;
  ctx.font = ft;
  const wt = ctx.measureText(t).width;
  const w = Math.ceil(we + wt + 16);
  c.width = w * r;
  c.height = h * r;
  ctx.scale(r, r);
  ctx.beginPath();
  ctx.roundRect(1, 1, w - 2, h - 2, 10);
  ctx.fillStyle = 'rgba(16, 25, 35, 0.92)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#6fa8d6';
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.font = fe;
  ctx.fillText(icon, 6, h / 2 + 1);
  ctx.font = ft;
  ctx.fillStyle = '#efe4c6';
  ctx.fillText(t, 8 + we, h / 2 + 1);
  return ctx.getImageData(0, 0, c.width, c.height);
}
// air-quality pill: EEA band colour dot + index
function airImage(aqi: number | null): ImageData {
  const r = 2, h = 20;
  const t = aqi == null ? '–' : String(Math.round(aqi));
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const ft = 'bold 12px Palatino, "Book Antiqua", Georgia, serif';
  ctx.font = ft;
  const w = Math.ceil(ctx.measureText(t).width + 26);
  c.width = w * r;
  c.height = h * r;
  ctx.scale(r, r);
  ctx.beginPath();
  ctx.roundRect(1, 1, w - 2, h - 2, 9);
  ctx.fillStyle = 'rgba(16, 25, 35, 0.92)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#c9a45c';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(11, h / 2, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = aqiBand(aqi).color;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(59, 42, 23, 0.6)';
  ctx.stroke();
  ctx.font = ft;
  ctx.fillStyle = '#efe4c6';
  ctx.textBaseline = 'middle';
  ctx.fillText(t, 20, h / 2 + 1);
  return ctx.getImageData(0, 0, c.width, c.height);
}
// faint wave marks for the sea (drawn between the depth bands and the land)
function wavesImage(): ImageData {
  const n = 64;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = 'rgba(159, 208, 242, 0.16)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (const [x, y] of [[8, 14], [40, 30], [16, 50], [50, 58]]) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 4, y - 4, x + 8, y);
    ctx.quadraticCurveTo(x + 12, y + 4, x + 16, y);
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, n, n);
}
function hatchImage(): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = NO_DATA;
  ctx.fillRect(0, 0, 16, 16);
  ctx.strokeStyle = 'rgba(59, 42, 23, 0.45)';
  ctx.lineWidth = 2;
  for (const o of [-16, 0, 16]) { ctx.beginPath(); ctx.moveTo(o, 16); ctx.lineTo(o + 16, 0); ctx.stroke(); }
  return ctx.getImageData(0, 0, 16, 16);
}

type PointFC = FeatureCollection<Point, Record<string, unknown>>;
const pointFC = <T>(rows: T[], f: (r: T, i: number) => [number, number, Record<string, unknown>]): PointFC => ({
  type: 'FeatureCollection',
  features: rows.map((r, i) => {
    const [lon, lat, properties] = f(r, i);
    return { type: 'Feature', properties, geometry: { type: 'Point', coordinates: [lon, lat] } };
  }),
});
// roads in sand tones over a dark casing (primary roads from zoom 7), railways as dark lines with light ties
function addTransportLayers() {
  map.addSource('transport', { type: 'geojson', data: transport.lines });
  const k: ExpressionSpecification = ['get', 'k'];
  const roads: ExpressionSpecification = ['match', k, ['motorway', 'trunk', 'primary'], true, false];
  const width = (m: number[], tr: number[], p: number[]): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'],
    5, ['match', k, 'motorway', m[0], 'trunk', tr[0], p[0]], 10, ['match', k, 'motorway', m[1], 'trunk', tr[1], p[1]],
    13, ['match', k, 'motorway', m[2], 'trunk', tr[2], p[2]]];
  // primary roads fade in between zoom 6.5 and 7.5
  const fade = (op: number): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], 6.5, ['match', k, 'primary', 0, op], 7.5, op];
  const round = { 'line-join': 'round', 'line-cap': 'round' } as const;
  map.addLayer({ id: 'roads-casing', type: 'line', source: 'transport', filter: roads, layout: round,
    paint: { 'line-color': '#1d1710', 'line-opacity': fade(0.55), 'line-width': width([3, 5.5, 8], [2.3, 4.5, 6.5], [0, 3, 5]) } });
  map.addLayer({ id: 'roads', type: 'line', source: 'transport', filter: roads, layout: round,
    paint: { 'line-color': ['match', k, 'motorway', '#f3e2b3', 'trunk', '#e2c98f', '#cdb98e'], 'line-opacity': fade(0.9),
      'line-width': width([1.6, 3.4, 5], [1.1, 2.6, 4], [0, 1.6, 3]) } });
  const railW = (a: number, b: number): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], 5, a, 10, b, 13, b * 1.6];
  map.addLayer({ id: 'rail', type: 'line', source: 'transport', filter: ['==', k, 'rail'],
    paint: { 'line-color': '#2a2119', 'line-width': railW(2, 3.2) } });
  map.addLayer({ id: 'rail-ties', type: 'line', source: 'transport', filter: ['==', k, 'rail'],
    paint: { 'line-color': '#efe4c8', 'line-width': railW(0.8, 1.4), 'line-dasharray': [2, 2.5] } });
  map.addLayer({ id: 'light-rail', type: 'line', source: 'transport', filter: ['==', k, 'light_rail'], minzoom: 9,
    paint: { 'line-color': '#2a2119', 'line-width': railW(1, 1.6), 'line-dasharray': [3, 1] } });
  map.addImage('m-station', badgeImage('🚉', '#3d4a5c'), { pixelRatio: 2 });
  map.addSource('stations', { type: 'geojson', data: pointFC(transport.stations, ([, , lon, lat], i) => [lon, lat, { i }]) });
  map.addLayer({ id: 'stations', type: 'symbol', source: 'stations', minzoom: 8.5,
    layout: { 'icon-image': 'm-station', 'icon-size': ['interpolate', ['linear'], ['zoom'], 8.5, 0.45, 11, 0.7] } });
}
function addMarkerLayers() {
  map.addImage('m-wonder', badgeImage('🏛️', '#a37c12'), { pixelRatio: 2 });
  map.addImage('m-heritage', badgeImage('🏺', '#7d6142'), { pixelRatio: 2 });
  map.addImage('m-religious', badgeImage('🛐', '#418d7f'), { pixelRatio: 2 });
  map.addImage('m-people', badgeImage('⭐', '#6e2450'), { pixelRatio: 2 });
  map.addImage('m-mine', badgeImage('⛏️', '#4b4f58'), { pixelRatio: 2 });
  map.addImage('m-energy', badgeImage('⚡', '#4b4f58'), { pixelRatio: 2 });
  map.addImage('m-phosphate', badgeImage('🏭', '#4b4f58'), { pixelRatio: 2 });
  map.addImage('m-fire', badgeImage('🔥', '#b8321f'), { pixelRatio: 2 });
  map.addImage('m-fixed', badgeImage('♨️', '#8a8a8a'), { pixelRatio: 2 });
  markers.places.forEach(([fr, ar, kind], i) => map.addImage(`pl-${i}`, labelImage(fr, ar, kind === 'city'), { pixelRatio: 2 }));

  map.addSource('wonders', { type: 'geojson', data: pointFC(markers.wonders, ([qid, , , lon, lat], i) => [lon, lat, { i, qid }]) });
  map.addSource('sites', { type: 'geojson', data: pointFC(markers.sites, ([qid, k, , , lon, lat, sl], i) => [lon, lat, { i, qid, k, sl }]) });
  map.addSource('births', { type: 'geojson', data: pointFC(markers.births, ([, lon, lat, , ppl], i) => [lon, lat, { i, n: ppl.length }]) });
  map.addSource('resources', { type: 'geojson', data: pointFC(markers.resources, ([k, , lon, lat], i) => [lon, lat, { i, k }]) });
  // governorate seats get a banner (layer 'seats') instead of a plain label
  const seat = new Set(markers.capitals.map(([, , , lon, lat]) => `${lon},${lat}`));
  map.addSource('places', { type: 'geojson', data: pointFC(markers.places, ([, , kind, lon, lat], i) =>
    [lon, lat, { i, kind, seat: seat.has(`${lon},${lat}`) }]) });
  map.addSource('seats', { type: 'geojson', data: pointFC([], () => [0, 0, {}]) }); // filled by addBanners()
  map.addSource('fires', { type: 'geojson', data: pointFC(fires.fires, ([lon, lat, , , , , , f], i) => [lon, lat, { i, f }]) });
  map.addSource('weather', { type: 'geojson', data: pointFC([], () => [0, 0, {}]) }); // filled by loadWeather()
  map.addSource('air', { type: 'geojson', data: pointFC([], () => [0, 0, {}]) }); // filled by loadAir()

  addTransportLayers();
  addGovNames();
  map.addLayer({ id: 'sites', type: 'symbol', source: 'sites', minzoom: 7.5,
    layout: { 'icon-image': ['match', ['get', 'k'], 'r', 'm-religious', 'm-heritage'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 7.5, 0.5, 11, 0.8], 'symbol-sort-key': ['-', 0, ['get', 'sl']] } });
  // phosphate plants from zoom 5 (6 sites), OSM mines & energy sites from zoom 7.5
  map.addLayer({ id: 'resources', type: 'symbol', source: 'resources', minzoom: 5,
    filter: ['any', ['==', ['get', 'k'], 'phosphate'], ['>=', ['zoom'], 7.5]],
    layout: { 'icon-image': ['concat', 'm-', ['get', 'k']], 'symbol-sort-key': ['match', ['get', 'k'], 'phosphate', 0, 1],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.55, 11, 0.8] } });
  // probable fires from zoom 5; fixed heat sources (flares, plants) only from zoom 7.5
  map.addLayer({ id: 'fires', type: 'symbol', source: 'fires', minzoom: 5,
    filter: ['any', ['==', ['get', 'f'], 0], ['>=', ['zoom'], 7.5]],
    layout: { 'icon-image': ['match', ['get', 'f'], 1, 'm-fixed', 'm-fire'], 'symbol-sort-key': ['get', 'f'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 11, 0.8] } });
  map.addLayer({ id: 'births', type: 'symbol', source: 'births', minzoom: 6,
    layout: { 'icon-image': 'm-people', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'icon-size': ['interpolate', ['linear'], ['get', 'n'], 1, 0.45, 30, 0.75, 300, 1] } });
  map.addLayer({ id: 'wonders', type: 'symbol', source: 'wonders',
    layout: { 'icon-image': 'm-wonder', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 9, 1] } });
  // labels last: placed first, so site badges give way to city names
  map.addLayer({ id: 'places-town', type: 'symbol', source: 'places', minzoom: 8,
    filter: ['all', ['==', ['get', 'kind'], 'town'], ['!', ['get', 'seat']]],
    layout: { 'icon-image': ['concat', 'pl-', ['to-string', ['get', 'i']]], 'icon-anchor': 'top', 'icon-offset': [0, 6] } });
  map.addLayer({ id: 'places-city', type: 'symbol', source: 'places', minzoom: 5.5,
    filter: ['all', ['==', ['get', 'kind'], 'city'], ['!', ['get', 'seat']]],
    layout: { 'icon-image': ['concat', 'pl-', ['to-string', ['get', 'i']]], 'icon-anchor': 'top', 'icon-offset': [0, 6] } });
  // weather pill sits just above the seat, its city label just below. Inserted under the labels so it is placed
  // after them: pills give way to city names and to each other (Grand Tunis shows one pill until zoomed in).
  map.addLayer({ id: 'weather', type: 'symbol', source: 'weather', minzoom: 5.5,
    layout: { 'icon-image': ['concat', 'w-', ['to-string', ['get', 'i']]], 'icon-anchor': 'bottom', 'icon-offset': [0, -2] } },
  'places-town');
  // air pill on the weather pill's line, just right of it (weather pills are at most ~64 px wide); name below
  map.addLayer({ id: 'air', type: 'symbol', source: 'air', minzoom: 6.5,
    layout: { 'icon-image': ['concat', 'a-', ['to-string', ['get', 'i']]], 'icon-anchor': 'bottom-left', 'icon-offset': [34, -2] } },
  'places-town');
  // banners on top, so they are placed first; the biggest governorate wins a collision
  map.addLayer({ id: 'seats', type: 'symbol', source: 'seats', minzoom: 4.5,
    layout: { 'icon-image': ['step', ['zoom'], ['concat', 'bn-', ['to-string', ['get', 'i']]],
      7, ['concat', 'bx-', ['to-string', ['get', 'i']]]],
      'icon-anchor': 'top', 'icon-offset': [0, 6], 'icon-padding': 1, 'symbol-sort-key': ['-', 0, ['get', 'pop']] } });
  applyMarkerVisibility();
}
// governorate name painted across its land in spaced serif capitals (Arabic: no letter spacing)
function govNameImage(text: string, arabic: boolean): ImageData {
  const r = 2, size = 22, track = arabic ? 0 : size * 0.32, h = size * 1.7;
  const font = arabic ? `${size + 3}px "Geeza Pro", "Noto Naskh Arabic", serif` : `${size}px Palatino, "Book Antiqua", Georgia, serif`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = font;
  const chars = arabic ? [text] : [...text.toUpperCase()];
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const w = widths.reduce((a, b) => a + b, 0) + track * (chars.length - 1) + 12;
  c.width = Math.ceil(w * r);
  c.height = Math.ceil(h * r);
  ctx.scale(r, r);
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  let x = 6;
  chars.forEach((ch, k) => {
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(12, 20, 30, 0.55)';
    ctx.strokeText(ch, x, h / 2);
    ctx.fillStyle = 'rgba(246, 236, 208, 0.9)';
    ctx.fillText(ch, x, h / 2);
    x += widths[k] + track;
  });
  return ctx.getImageData(0, 0, c.width, c.height);
}
// area-weighted centre of each governorate (from its delegations); small governorates only show closer in
function addGovNames() {
  const acc: Record<string, { a: number; x: number; y: number; fr: string; ar: string }> = {};
  for (const [did, f] of Object.entries(delegGeom)) {
    const g = deleg[did];
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : (f.geometry as unknown as { coordinates: number[][][][] }).coordinates);
    for (const ring of polys.map((p) => p[0])) {
      let a = 0, cx = 0, cy = 0;
      for (let k = 0; k < ring.length - 1; k++) {
        const [x0, y0] = ring[k], [x1, y1] = ring[k + 1], cr = x0 * y1 - x1 * y0;
        a += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr;
      }
      if (!a) continue;
      const s = (acc[g.gov] ??= { a: 0, x: 0, y: 0, fr: g.gov_fr, ar: g.gov_ar });
      s.a += a / 2; s.x += cx / 6; s.y += cy / 6; // shoelace: Σ cx/6 = area × centroid
    }
  }
  const govs = Object.values(acc);
  govs.forEach((g, i) => map.addImage(`gn-${i}`, govNameImage(nm(g.fr, g.ar), lang === 'ar'), { pixelRatio: 2 }));
  const km2 = (g: (typeof govs)[number]) => Math.abs(g.a) * 111.3 ** 2 * Math.cos((g.y / g.a) * Math.PI / 180);
  map.addSource('gov-names', { type: 'geojson', data: pointFC(govs, (g, i) => {
    const s = km2(g);
    return [g.x / g.a, g.y / g.a, { i, z: s >= 6000 ? 0 : s >= 2500 ? 6.5 : s >= 1000 ? 7.2 : 8 }];
  }) });
  map.addLayer({ id: 'gov-names', type: 'symbol', source: 'gov-names', maxzoom: 9.5,
    filter: ['>=', ['zoom'], ['get', 'z']],
    layout: { 'icon-image': ['concat', 'gn-', ['to-string', ['get', 'i']]], 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 7, 0.75, 9, 1] },
    paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 8.5, 0.85, 9.5, 0] } });
}
// banners at the 24 governorate seats (banners.ts): population, and close up the five yields
let govS: Record<string, GovStats> = {};
const bannerLenses = () => BANNER_YIELDS.map((id) => index.lenses.find((l) => l.id === id)!).filter((l) => l && l.available.length);
async function addBanners() {
  const lenses = bannerLenses();
  const [pop, ...datas] = await Promise.all([getLens('population'), ...lenses.map((l) => getLens(l.id))]);
  const govOf = Object.fromEntries(Object.values(deleg).map((d) => [d.id, d.gov]));
  for (const g of govStats(govOf, pop, datas, markers.capitals.map(([gov]) => gov))) govS[g.gov] = g;
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 3 });
  const one = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  markers.capitals.forEach(([gov, , , , , did], i) => {
    const g = govS[gov], d = deleg[did];
    const sp = g.special ? defOf(g.special) : null;
    const spec = { name: nm(d.gov_fr, d.gov_ar), arabic: lang === 'ar', pop: g.pop == null ? '–' : compact.format(g.pop),
      color: g.special ? RAMPS[g.special][3] : '#4d5d70', icon: sp?.icon ?? null };
    map.addImage(`bn-${i}`, bannerImage({ ...spec, yields: null }), { pixelRatio: 2 });
    map.addImage(`bx-${i}`, bannerImage({ ...spec, yields: lenses.map((l) =>
      [l.icon, g.scores[l.id] == null ? '–' : one.format(g.scores[l.id]!)] as [string, string]) }), { pixelRatio: 2 });
  });
  (map.getSource('seats') as GeoJSONSource).setData(pointFC(markers.capitals, ([gov, , , lon, lat], i) =>
    [lon, lat, { i, pop: govS[gov].pop ?? 0 }]));
}
function govHTML(i: number, full: boolean): string {
  const [gov, sfr, sar, , , did] = markers.capitals[i];
  const d = deleg[did], g = govS[gov];
  const n = Object.keys(govS).length;
  const rows = bannerLenses().map((l) => {
    const v = g.scores[l.id], r = g.ranks[l.id];
    return `<tr><td>${l.icon} ${L(l.label)}</td><td><span class="meter"><i style="width:${v == null ? 0 : Math.round(v * 10)}%"></i></span> ${
      v == null ? t('no_data') : nf(1).format(v)}</td><td class="rk">${r == null ? '' : t('gov_rank', { r, n })}</td></tr>`;
  }).join('');
  const sp = g.special ? defOf(g.special) : null;
  const placeI = markers.places.findIndex(([, , , lon, lat]) => lon === markers.capitals[i][3] && lat === markers.capitals[i][4]);
  return `<div class="kind">${t('gov_kind', { s: esc(nm(sfr, sar)) })}</div>${names(d.gov_fr, d.gov_ar)}
    <div class="hexinfo">${t('gov_pop')} <b>${g.pop == null ? t('no_data') : nf(0).format(g.pop)}</b></div>
    <table class="yields gov-yields">${rows}</table>
    <p class="note">${sp ? t('gov_special', { l: `${sp.icon} ${L(sp.label)}`, k: TOP_QUARTER, n }) : t('gov_nospecial', { k: TOP_QUARTER, n })}</p>
    <p class="note">${t('gov_method')}</p>
    ${full ? (placeI >= 0 ? `<button type="button" class="gov-city" data-p="${placeI}">${t('gov_city_btn', { s: esc(nm(sfr, sar)) })}</button>` : '')
      : `<p class="note">${t('gov_click')}</p>`}
    <div class="src">${t('gov_src', { s: sourceName('ins_rgph') })}</div>`;
}
function openGov(i: number) {
  const gov = markers.capitals[i][0];
  fitDelegations(Object.keys(deleg).filter((d) => deleg[d].gov === gov));
  openCard(govHTML(i, true));
  $('#card .gov-city')?.addEventListener('click', async (e) =>
    openCard(await cityView(Number((e.currentTarget as HTMLElement).dataset.p))));
}
// live air quality (CAMS model via Open-Meteo): one request at page load; on failure the layer stays empty
async function loadAir() {
  try {
    air = await fetchAir(markers.capitals.map(([, , , lon, lat]) => [lon, lat]));
  } catch (err) {
    console.warn('air quality unavailable:', err);
    MARKER_GROUPS.air.label = t('air_unavailable');
    buildLayersMenu();
    return;
  }
  air.forEach((a, i) => map.addImage(`a-${i}`, airImage(a.aqi), { pixelRatio: 2 }));
  (map.getSource('air') as GeoJSONSource).setData(pointFC(markers.capitals, ([, , , lon, lat], i) => [lon, lat, { i }]));
}
// live weather: one Open-Meteo request at page load; if it fails the layer stays empty (no invented values)
async function loadWeather() {
  try {
    weather = await fetchWeather(markers.capitals.map(([, , , lon, lat]) => [lon, lat]));
  } catch (err) {
    console.warn('weather unavailable:', err);
    MARKER_GROUPS.weather.label = t('weather_unavailable');
    buildLayersMenu();
    return;
  }
  weather.forEach((w, i) => map.addImage(`w-${i}`, weatherImage(describe(w.code, w.isDay).icon, w.temp), { pixelRatio: 2 }));
  (map.getSource('weather') as GeoJSONSource).setData(
    pointFC(markers.capitals, ([, , , lon, lat], i) => [lon, lat, { i }]));
}
function applyMarkerVisibility() {
  for (const g of Object.values(MARKER_GROUPS))
    for (const l of g.layers) map.setLayoutProperty(l, 'visibility', g.on ? 'visible' : 'none');
  const on = Object.values(MARKER_GROUPS).filter((g) => g.on).length;
  $('#layers-btn').innerHTML = `${iconLabel(t('layers_btn'))} <span class="badge">${on}</span>`;
}

async function init() {
  const [idx, hexes, topo, pv, mk, ctx] = await Promise.all([
    getJSON<Index>('index.json'),
    getJSON<Hexes>('geo/hexes.json'),
    getJSON<Topology<{ delegations: GeometryCollection<DelegProps> }>>('geo/delegations.topo.json'),
    getJSON<Provenance>('provenance.json'),
    getJSON<Markers>('markers.json'),
    getJSON<FeatureCollection>('geo/context.json'),
    getJSON<Transport>('geo/transport.json').then((x) => (transport = x)).catch((e) => console.warn('transport.json unavailable:', e)),
    // national figures for the top bar; if missing the bar stays empty (nothing invented)
    getJSON<{ items: NatItem[]; ages: Record<string, number> }>('national.json').then((n) => { national = n.items; natAges = n.ages; }).catch((e) => console.warn('national.json unavailable:', e)),
    // refreshed daily by the GitHub Action; if missing the layer is empty and says so
    getJSON<Fires>('live/fires.json').then((f) => (fires = f)).catch(() => {
      MARKER_GROUPS.fires.label = t('fires_unavailable');
    }),
  ]);
  index = idx;
  prov = pv;
  markers = mk;
  sparseRule = hexes.sparse_rule;
  const obj = topo.objects.delegations;
  const delegFC = feature(topo, obj) as unknown as FeatureCollection<Polygon, DelegProps>;
  delegFC.features.forEach((f) => { deleg[f.properties.id] = f.properties; delegGeom[f.properties.id] = f; });
  ids.admin2 = delegFC.features.map((f) => f.properties.id);

  const hexFC: FeatureCollection<Polygon> = { type: 'FeatureCollection', features: [] };
  const hexPts: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
  for (const [h, di, t, sp] of hexes.cells) {
    hexDeleg[h] = hexes.delegations[di];
    hexTerrain[h] = t;
    hexSparse[h] = sp === 1;
    ids.h3.push(h);
    hexFC.features.push({ type: 'Feature', properties: { id: h, t: t ?? 'none' },
      geometry: { type: 'Polygon', coordinates: [cellToBoundary(h, true)] } } as Feature<Polygon>);
    const [lat, lng] = cellToLatLng(h);
    if (t) hexPts.features.push({ type: 'Feature', properties: { t }, geometry: { type: 'Point', coordinates: [lng, lat] } });
  }
  // lens files are arrays in hexes.json order (the topology may list delegations in another order)
  setUnitOrder({ admin2: hexes.delegations, h3: ids.h3 });
  const sameGov = (a: any, b: any) => a !== b && a.properties.gov === b.properties.gov;
  const diffGov = (a: any, b: any) => a !== b && a.properties.gov !== b.properties.gov;

  await new Promise<void>((r) => (map.loaded() ? r() : map.once('load', () => r())));
  for (const [t, s] of Object.entries(TERRAIN_STYLE)) map.addImage(`t-${t}`, glyphImage(s.glyph), { pixelRatio: 2 });

  map.addSource('deleg', { type: 'geojson', data: delegFC, promoteId: 'id' });
  map.addSource('hex', { type: 'geojson', data: hexFC, promoteId: 'id' });
  map.addSource('hexpts', { type: 'geojson', data: hexPts });
  map.addSource('deleg-lines', { type: 'geojson', data: mesh(topo, obj, sameGov) });
  map.addSource('gov-lines', { type: 'geojson', data: mesh(topo, obj, diffGov) });
  map.addSource('outline', { type: 'geojson', data: mesh(topo, obj, (a, b) => a === b) });

  // background (Natural Earth): sea depth bands, surf glow along every coast, then land in the fog colour
  map.addSource('context', { type: 'geojson', data: ctx });
  ['d200', 'd1000', 'd2000', 'd3000', 'd4000'].forEach((k, i) => map.addLayer({ id: `sea-${k}`, type: 'fill', source: 'context',
    filter: ['==', ['get', 'k'], k], paint: { 'fill-color': SEA[i + 1], 'fill-antialias': false } }));
  map.addImage('waves', wavesImage(), { pixelRatio: 2 });
  map.addLayer({ id: 'sea-waves', type: 'background', paint: { 'background-pattern': 'waves' } });
  map.addLayer({ id: 'coast-glow', type: 'line', source: 'context', filter: ['==', ['get', 'k'], 'land'],
    paint: { 'line-color': SEA_GLOW, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 12, 10, 26], 'line-blur': ['interpolate', ['linear'], ['zoom'], 5, 10, 10, 20], 'line-opacity': 0.5 } });
  map.addLayer({ id: 'coast-surf', type: 'line', source: 'context', filter: ['==', ['get', 'k'], 'land'],
    paint: { 'line-color': SEA_GLOW, 'line-width': 2.4, 'line-opacity': 0.55 } });
  map.addLayer({ id: 'land', type: 'fill', source: 'context', filter: ['==', ['get', 'k'], 'land'], paint: { 'fill-color': LAND } });
  map.addLayer({ id: 'outline-glow', type: 'line', source: 'outline',
    paint: { 'line-color': '#ecd08e', 'line-width': 10, 'line-blur': 8, 'line-opacity': 0.4 } });
  // units outside the range picked on the legend histogram fade (feature-state 'out')
  const fade: ExpressionSpecification = ['case', ['boolean', ['feature-state', 'out'], false], 0.16, 0.95];
  map.addLayer({ id: 'deleg-fill', type: 'fill', source: 'deleg', paint: { 'fill-color': NO_DATA, 'fill-opacity': fade } });
  map.addLayer({ id: 'hex-fill', type: 'fill', source: 'hex', paint: { 'fill-color': NO_DATA, 'fill-opacity': fade } });
  // Terrain view: hand-drawn marks per class over the class colours (textures.ts)
  for (const k of TEXTURED) map.addImage(`tex-${k}`, terrainTexture(k), { pixelRatio: 2 });
  map.addLayer({ id: 'hex-tex', type: 'fill', source: 'hex', filter: ['!=', ['get', 't'], 'none'],
    paint: { 'fill-pattern': ['concat', 'tex-', ['get', 't']], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.55, 8, 1] } });
  // hatching over sparse hexes whose current value is null by design (feature-state 'sp')
  map.addImage('hatch', hatchImage(), { pixelRatio: 2 });
  map.addLayer({ id: 'hex-sparse', type: 'fill', source: 'hex',
    paint: { 'fill-pattern': 'hatch', 'fill-opacity': ['case', ['boolean', ['feature-state', 'sp'], false], 1, 0] } });
  map.addLayer({ id: 'hex-line', type: 'line', source: 'hex',
    paint: { 'line-color': INK, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.12, 9, 0.35], 'line-width': 0.6 } });
  map.addLayer({ id: 'deleg-line', type: 'line', source: 'deleg-lines',
    paint: { 'line-color': INK, 'line-opacity': 0.45, 'line-width': 0.7, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'gov-line', type: 'line', source: 'gov-lines', paint: { 'line-color': INK, 'line-width': 1.6, 'line-opacity': 0.8 } });
  // gold edge: keeps the darkest ramp steps apart from the dark land around Tunisia (see colors.ts)
  map.addLayer({ id: 'outline-line', type: 'line', source: 'outline', paint: { 'line-color': '#c9a45c', 'line-width': 2 } });
  // one class glyph per hexagon, close up only: the textures already tell the classes apart
  map.addLayer({ id: 'glyphs', type: 'symbol', source: 'hexpts', minzoom: 9.5,
    layout: { 'icon-image': ['concat', 't-', ['get', 't']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 9.5, 0.6, 11, 0.9],
      'icon-allow-overlap': true } });
  for (const lv of ['h3', 'admin2'] as Level[]) {
    map.addLayer({ id: `${SRC[lv]}-hover`, type: 'line', source: SRC[lv],
      paint: { 'line-color': '#ecd08e', 'line-width': 3,
        'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0] } });
  }
  addMarkerLayers();
  loadWeather();
  loadAir();
  addBanners().catch((err) => console.warn('banners unavailable:', err));

  buildLensBar();
  buildYields();
  buildLayersMenu();
  bindMenus();
  bindLevel();
  bindHover();
  buildAlmanac();
  buildSearch();
  bindShare();
  bindKeys();
  buildMinimap();
  $('#council-btn').addEventListener('click', toggleCouncil);
  const url = restoreUrl();
  await render();
  return url;
}

// ------------------------------------------------------------------ rendering
function percentileNormalizer(vals: number[]): (v: number) => number {
  const s = [...vals].sort((a, b) => a - b);
  const n = s.length;
  return (v) => {
    let lo = 0, hi = n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (s[mid] < v) lo = mid + 1; else hi = mid; }
    let up = lo;
    while (up < n && s[up] === v) up++;
    return n > 1 ? ((lo + up - 1) / 2) / (n - 1) : 0.5; // mid-rank of ties
  };
}
function quantiles(vals: number[]): number[] {
  const s = [...vals].sort((a, b) => a - b);
  return [0, 0.25, 0.5, 0.75, 1].map((q) => s[Math.round(q * (s.length - 1))]);
}

let rendered = false;
let scale: { ramp: string[]; norm: (v: number) => number } | null = null;
async function render(legend = true) {
  // lens, metric or level change: the old map fades out over the new one
  const fadeOut = legend && rendered && !reduceMotion ? await crossfade() : null;
  rendered = true;
  const data = isLive(state.active) ? await liveLens(state.active)
    : isClient(state.active) ? livabilityLens(await loadLivability(index), livW, hexDeleg) : await getLens(state.active);
  const lvl = data.levels[state.level];
  const classMode = state.metric === 'terrain';
  const values: Values | null = classMode ? null : state.metric === 'score' ? lvl.score ?? {} : lvl.metrics[state.metric] ?? {};
  current = { data, values, classMode };
  const ramp = rampFor(state.active, state.metric === 'score' ? null : state.metric);
  const src = SRC[state.level];

  for (const lv of ['h3', 'admin2'] as Level[]) {
    const vis = lv === state.level ? 'visible' : 'none';
    map.setLayoutProperty(FILL[lv], 'visibility', vis);
    map.setLayoutProperty(`${SRC[lv]}-hover`, 'visibility', vis);
  }
  map.setLayoutProperty('hex-line', 'visibility', state.level === 'h3' ? 'visible' : 'none');
  map.setLayoutProperty('hex-sparse', 'visibility', state.level === 'h3' ? 'visible' : 'none');
  map.setLayoutProperty('glyphs', 'visibility', state.level === 'h3' && classMode ? 'visible' : 'none');
  map.setLayoutProperty('hex-tex', 'visibility', state.level === 'h3' && classMode ? 'visible' : 'none');

  let breaks: number[] = [];
  if (classMode) {
    const m: unknown[] = ['match', ['get', 't']];
    for (const [t, s] of Object.entries(TERRAIN_STYLE)) m.push(t, s.color);
    m.push(NO_DATA);
    map.setPaintProperty('hex-fill', 'fill-color', m as ExpressionSpecification);
    for (const id of ids.h3) map.setFeatureState({ source: 'hex', id }, { sp: false, out: false });
    scale = null;
  } else {
    const present = Object.values(values!).filter((v): v is number => v !== null);
    const norm = state.metric === 'score' ? (v: number) => v / 10 : percentileNormalizer(present);
    if (state.metric !== 'score') breaks = quantiles(present);
    scale = { ramp, norm };
    for (const id of ids[state.level]) {
      const v = values![id];
      const isNull = v === null || v === undefined;
      map.setFeatureState({ source: src, id }, { v: isNull ? null : norm(v), out: false,
        sp: state.level === 'h3' && isNull && hexSparse[id] && !isLive(state.active) && !isClient(state.active) });
    }
    const interp: unknown[] = ['interpolate', ['linear'], ['feature-state', 'v']];
    ramp.forEach((c, i) => interp.push(i / (ramp.length - 1), c));
    map.setPaintProperty(FILL[state.level], 'fill-color',
      ['case', ['==', ['typeof', ['feature-state', 'v']], 'number'], interp, NO_DATA] as unknown as ExpressionSpecification);
  }
  legendScale = classMode ? null : { ramp, ticks: state.metric === 'score'
    ? [0, 2.5, 5, 7.5, 10].map((x) => nf(1).format(x)) : breaks.map((b) => fmt(state.metric, b, false)) };
  if (legend) await renderLegend();
  else { livTop(); drawHist(); }
  paintMinimap();
  fadeOut?.();
  syncUrl();
}
// snapshot of the current map laid over it; the returned function fades it out once the new colours are drawn
async function crossfade(): Promise<() => void> {
  const shot = await grab(map);
  shot.className = 'fade';
  $('#map').appendChild(shot);
  return () => {
    map.once('render', () => requestAnimationFrame(() => {
      shot.style.opacity = '0';
      setTimeout(() => shot.remove(), 500);
    }));
    map.triggerRepaint(); // same colours (lens picked again): no style change would trigger a frame
  };
}
// colour of a normalised value (0–1) on a ramp, as MapLibre interpolates it (linear RGB)
function rampColor(ramp: string[], x: number): string {
  const p = Math.min(Math.max(x, 0), 1) * (ramp.length - 1);
  const i = Math.min(Math.floor(p), ramp.length - 2), f = p - i;
  const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const [a, b] = [rgb(ramp[i]), rgb(ramp[i + 1])];
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',')})`;
}
// legend histogram (histogram.ts) of the values on screen; picking a range fades the other units
function drawHist() {
  const box = document.querySelector<HTMLElement>('#hist');
  if (!box || !current || current.classMode || !scale) return;
  const { ramp, norm } = scale;
  const vals = ids[state.level].map((id) => current!.values![id]).filter((v): v is number => v != null);
  const score = state.metric === 'score';
  drawHistogram(box, {
    values: vals, score,
    colorAt: (v) => rampColor(ramp, norm(v)),
    fmt: (v) => (score ? nf(1).format(v) : fmt(state.metric, v, false)),
    count: (n) => t(state.level === 'h3' ? 'n_hex' : 'n_deleg', { n: nf(0).format(n) }),
    text: { hint: t(noHover ? 'hist_hint_touch' : 'hist_hint'), all: t('hist_all'), log: t('hist_log') },
    onFilter: (inRange) => {
      const src = SRC[state.level];
      for (const id of ids[state.level]) {
        const v = current!.values![id];
        map.setFeatureState({ source: src, id }, { out: !!inRange && (v == null || !inRange(v)) });
      }
    },
  });
}

// ------------------------------------------------------------------ UI: lens bar, level, legend
// lens menu: grouped by theme; the dock keeps four favourites one click away
const LENS_GROUPS: [Parameters<typeof t>[0], string[]][] = [
  ['lg_base', ['terrain']],
  ['lg_yields', ['food', 'production', 'gold', 'science', 'culture', 'faith', 'amenities']],
  ['lg_people', ['population', 'jobs', 'education', 'civic', 'internet']],
  ['lg_land', ['climate', 'farming', 'water']],
  ['lg_life', ['livability', 'beach']],
];
const FAVS = ['terrain', 'population', 'water', 'livability'];
// colour strip under each lens button: its ramp (terrain: its class colours)
function lensRamp(id: string): string {
  const cols = id === 'terrain' ? Object.values(TERRAIN_STYLE).map((s) => s.color)
    : rampFor(id, isLens(id) ? null : index.views.find((v) => v.id === id)?.metrics[0] ?? null);
  return `linear-gradient(90deg, ${cols.join(', ')})`;
}
function buildLensBar() {
  const items = [...index.views.map((v) => ({ ...v, kind: 'view' as const, ok: true, missing: [] as string[] })),
    ...index.lenses.map((l) => ({ ...l, kind: 'lens' as const, ok: l.available.length > 0 }))];
  const byId = new Map(items.map((it) => [it.id, it]));
  const make = (id: string, cls: string) => {
    const it = byId.get(id)!;
    const b = document.createElement('button');
    b.className = `lens ${it.kind} ${cls}`;
    b.dataset.id = it.id;
    b.innerHTML = `<span class="ic">${it.icon}</span><span class="lb">${L(it.label)}</span>`;
    if (!it.ok) {
      b.disabled = true;
      const hold = 'hold_until_phase' in it ? it.hold_until_phase : null;
      b.title = hold ? t('soon_hold', { n: hold }) : t('soon_missing', { list: it.missing.map(planned).join(', ') });
      b.innerHTML += `<span class="soon">${t('soon')}</span>`;
    } else {
      b.title = lang === 'ar' ? `${it.label.ar} · ${it.label.fr}` : `${L(it.label)} · ${it.label.ar}`;
    }
    b.style.setProperty('--ramp', lensRamp(id));
    b.addEventListener('click', () => { closeMenus(); selectLens(it.id); });
    return b;
  };
  // every lens appears once in the menu, even one the groups above forget
  const placed = new Set(LENS_GROUPS.flatMap(([, ids]) => ids));
  const groups = LENS_GROUPS.map(([k, ids]) => [k, ids.filter((id) => byId.has(id))] as [typeof k, string[]]);
  groups[groups.length - 1][1].push(...items.filter((it) => !placed.has(it.id)).map((it) => it.id));
  const nav = $('#lenses');
  nav.innerHTML = `<h3>${t('lenses_h')}<button class="close" aria-label="${t('close')}">✕</button></h3><div class="lg-grid"></div>`;
  nav.querySelector('.close')!.addEventListener('click', closeMenus);
  for (const [k, ids] of groups) {
    if (!ids.length) continue;
    const sec = document.createElement('section');
    sec.innerHTML = `<h4>${t(k)}</h4><div class="lg-items"></div>`;
    ids.forEach((id) => sec.querySelector('.lg-items')!.appendChild(make(id, '')));
    nav.querySelector('.lg-grid')!.appendChild(sec);
  }
  FAVS.filter((id) => byId.has(id)).forEach((id) => $('#favs').appendChild(make(id, 'fav')));
  markActive();
}
function markActive() {
  document.querySelectorAll<HTMLButtonElement>('#lenses .lens, #favs .lens').forEach((b) => b.classList.toggle('on', b.dataset.id === state.active));
  // the menu button names the lens on screen when it is not one of the favourites
  const def = FAVS.includes(state.active) ? null : defOf(state.active);
  const btn = $('#lenses-btn');
  btn.innerHTML = def ? `<span class="ic">${def.icon}</span><span class="bl">${L(def.label)}</span> ▴` : `${iconLabel(t('lenses_btn'))} ▴`;
  btn.classList.toggle('on', !!def);
  btn.title = t('lenses_tip');
}
// dock pop-ups (lens menu, map layers): one open at a time, closed by a click elsewhere or Esc
function closeMenus() {
  $('#lenses-menu').classList.add('hidden');
  $('#layers-menu').classList.add('hidden');
}
function bindMenus() {
  const pair: [string, string][] = [['#lenses-btn', '#lenses-menu'], ['#layers-btn', '#layers-menu']];
  for (const [b, m] of pair) {
    $(b).addEventListener('click', (ev) => {
      ev.stopPropagation();
      const open = $(m).classList.contains('hidden');
      closeMenus();
      if (!open) return;
      $(m).classList.remove('hidden');
      // above its button, kept on screen
      const r = $(b).getBoundingClientRect(), w = $(m).offsetWidth;
      $(m).style.left = `${Math.max(8, Math.min(rtl ? r.left : r.right - w, innerWidth - w - 8))}px`;
    });
  }
  addEventListener('click', (ev) => {
    if (!pair.some(([, m]) => $(m).contains(ev.target as Node))) closeMenus();
  });
}
function buildLayersMenu() {
  const menu = $('#layers-menu');
  menu.innerHTML = `<h3>${t('layers_h')}</h3>${Object.entries(MARKER_GROUPS).map(([k, g]) =>
    `<label class="sw"><span>${g.label}</span><input type="checkbox" role="switch" data-group="${k}" ${g.on ? 'checked' : ''}></label>`).join('')}`;
  menu.querySelectorAll<HTMLInputElement>('input').forEach((cb) => cb.addEventListener('change', () => {
    MARKER_GROUPS[cb.dataset.group as keyof typeof MARKER_GROUPS].on = cb.checked;
    applyMarkerVisibility();
  }));
  $('#layers-btn').title = t('layers_tip');
}
function metricOptions(id: string): string[] {
  if (isClient(id)) return ['score'];
  if (isLens(id)) return ['score', ...index.lenses.find((l) => l.id === id)!.available];
  const ms = index.views.find((v) => v.id === id)!.metrics;
  return id === 'terrain' && state.level === 'h3' ? ['terrain', ...ms] : ms;
}
function selectLens(id: string, metric?: string) {
  state.active = id;
  const opts = metricOptions(id);
  state.metric = metric && opts.includes(metric) ? metric : opts[0];
  markActive();
  closeCard();
  render();
}
function bindLevel() {
  document.querySelectorAll<HTMLButtonElement>('#level button').forEach((b) =>
    b.addEventListener('click', () => {
      state.level = b.dataset.level as Level;
      document.querySelectorAll('#level button').forEach((x) => x.classList.toggle('on', x === b));
      if (!metricOptions(state.active).includes(state.metric)) state.metric = metricOptions(state.active)[0];
      clearHover();
      closeCard();
      render();
    }));
}

async function renderLegend() {
  const def = defOf(state.active);
  const el = $('#legend');
  const opts = metricOptions(state.active);
  const select = opts.length > 1
    ? `<select id="metric">${opts.map((m) => `<option value="${m}" ${m === state.metric ? 'selected' : ''}>${label(m)}</option>`).join('')}</select>`
    : `<div class="metric-name">${label(state.metric)}</div>`;
  // visible: what the colours mean; folded under "Method and indicators": how they are computed
  let body = '', method = '';
  if (current!.classMode) {
    body = `<ul class="classes">${Object.entries(TERRAIN_STYLE).map(([k, s]) =>
      `<li><i class="tex" style="background:${s.color} url(${textureURL(k, s.color)}) center / 24px"></i>${s.glyph} ${L(index.terrain[k])}${lang === 'ar' ? '' : ` <span class="ar" dir="rtl">${index.terrain[k].ar}</span>`}</li>`).join('')}</ul>`;
    method = `<p class="note">${t('terrain_note')}</p>`;
  } else {
    body = `<div id="hist" dir="ltr"></div>
      ${state.metric !== 'score' ? `<div class="unit">${index.metrics[state.metric].pct ? '%' : unit(index.metrics[state.metric].unit)}</div>` : ''}
      ${REVERSED.has(state.metric) ? `<p class="note">${({ poverty_rate: t('rev_poverty'), wave_height: t('rev_wave'), unemployment_rate: t('rev_unemployment'),
        unemployment_rate_women: t('rev_unemployment'), unemployment_rate_men: t('rev_unemployment'), illiteracy_rate: t('rev_illiteracy'),
        illiteracy_rate_women: t('rev_illiteracy') } as Record<string, string>)[state.metric] ?? t('rev_default')}</p>` : ''}`;
    method = state.metric === 'score' && (isLive(state.active) || isClient(state.active)) ? ''
      : `<p class="note">${state.metric === 'score' ? t('score_note') : t('quantile_note')}</p>`;
  }
  const shown = isClient(state.active) ? CRITERIA.filter((c) => livW[c.id] !== 0).map((c) => c.key)
    : state.metric === 'score' ? (index.lenses.find((x) => x.id === state.active)?.available ?? []) : [state.metric];
  let lensInfo = lensInfoHTML(state.active);
  const live = isLive(state.active);
  if (live) lensInfo = await beachInfo();
  if (isClient(state.active)) lensInfo = livPanel();
  const caveats = caveatsFor(shown);
  const sparse = !live && state.level === 'h3' && !current!.classMode && ids.h3.some((h) => hexSparse[h] && current!.values![h] == null);
  // "Où vivre": the sliders are the lens itself, they stay in view
  const client = isClient(state.active);
  el.innerHTML = `<h2><button class="fold" aria-expanded="${legendOpen}" aria-label="${t('legend_toggle')}">${legendOpen ? '▾' : '▴'}</button><span class="lt">${def.icon} ${L(def.label)}</span>${lang === 'ar' ? '' : ` <span class="ar" dir="rtl">${def.label.ar}</span>`}</h2>
    ${live ? await daySelect() : ''}${select}${body}${client ? lensInfo : ''}${caveats}
    <div class="nodata"><i style="background:${NO_DATA}"></i> ${live && beachData ? t('no_coast') : t('no_data')}</div>
    ${sparse ? `<div class="nodata"><i class="hatch"></i> ${t('sparse_legend', { n: sparseRule.min_pop })}</div>` : ''}
    <p class="src">${sourcesLine(shown)}</p>
    <details class="method"><summary>${t('legend_more')}</summary>${method}${client ? '' : lensInfo}
      <p class="lvl">${state.level === 'h3' ? t('level_h3') : t('level_admin2')}</p></details>`;
  $('#metric')?.addEventListener('change', (e) => {
    state.metric = (e.target as HTMLSelectElement).value;
    render();
  });
  if (client) bindLivPanel();
  drawHist();
  el.classList.toggle('folded', !legendOpen);
  el.querySelector('h2')!.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.fold') || narrow()) setLegendOpen(!legendOpen);
  });
  $('#day')?.addEventListener('change', (e) => {
    state.day = Number((e.target as HTMLSelectElement).value);
    render();
  });
}
const dayName = (date: string, k: number) => (k === 0 ? t('today') : k === 1 ? t('tomorrow')
  : new Date(`${date}T12:00`).toLocaleDateString(locale, { weekday: 'long' }).replace(/^./, (c) => c.toUpperCase()));
async function daySelect(): Promise<string> {
  const b = await beach;
  if (!b) return '';
  return `<select id="day">${b.dates.slice(0, DAYS).map((d, k) => `<option value="${k}" ${k === state.day ? 'selected' : ''}>${
    dayName(d, k)} · ${new Date(`${d}T12:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long' })}</option>`).join('')}</select>`;
}
// how the live beach score is made (absolute comfort scale, not a ranking)
async function beachInfo(): Promise<string> {
  const b = await beach;
  if (!b) return `<p class="caveat">${t('beach_unavailable', { e: esc(beachError) })}</p>`;
  const l = index.lenses.find((x) => x.id === state.active)!;
  const wsum = Object.values(l.weights).reduce((a, w) => a + w, 0);
  const rule = { sea_temperature: t('beach_rule_sea'), wave_height: t('beach_rule_wave'),
    air_temperature_max: t('beach_rule_air') } as Record<keyof typeof COMFORT, string>;
  return `<p class="note">${t('beach_note', {
    weights: Object.entries(l.weights).map(([m, w]) => `${label(m)} (${Math.round((w / wsum) * 100)} %)`).join(', '),
    rules: Object.values(rule).join(' ; ') })}</p>
    <p class="note">${t('beach_sea_note', { median: nf(0).format(b.snapKm.median), max: nf(0).format(b.snapKm.max) })}</p>`;
}
// data-quality caveats for the metrics on screen (sources that only count what is documented)
function caveatsFor(metrics: string[]): string {
  const sids = new Set(metrics.map((m) => index.metrics[m]?.levels[state.level]?.source_id));
  const out: string[] = [];
  if (sids.has('osm') || sids.has('osm_access'))
    out.push(t('caveat_osm'));
  if (sids.has('wikidata')) out.push(t('caveat_wikidata'));
  return out.map((x) => `<p class="caveat">⚠️ ${x}</p>`).join('');
}
const per = (p: string | I18n) => (typeof p === 'string' ? p : L(p));

function sourcesLine(metrics: string[], level?: Level): string {
  const parts = new Set<string>();
  // "Où vivre" works on delegation values at both levels (hexes show their delegation's score)
  const lv: Level = level ?? (isClient(state.active) ? 'admin2' : state.level);
  const culture = index.lenses.find((l) => l.id === 'culture')?.available ?? [];
  for (const m of metrics.flatMap((x) => (x === CULTURE ? culture : [x]))) {
    if (m === 'terrain') { parts.add('Copernicus DEM, ESA WorldCover, CHIRPS'); continue; }
    if (m === COASTAL) { parts.add(t('liv_coast_src')); continue; }
    const meta = index.metrics[m]?.levels[lv];
    // each part isolated as a whole, so Latin names and Arabic labels do not reorder across parts
    if (meta) parts.add(`<bdi>${sourceName(meta.source_id)} (<bdi>${per(index.metrics[m].period)}</bdi>)${meta.estimated ? ` — ${t('estimated')}` : ''}${
      meta.from_level ? ` — ${meta.from_level === 'admin1' ? t('value_gov') : t('value_deleg')}` : ''}</bdi>`);
  }
  return parts.size ? t('source', { s: [...parts].join(' · ') }) : '';
}

// ------------------------------------------------------------------ tooltip + card
let hovered: string | null = null;
function clearHover() {
  if (hovered) for (const lv of ['h3', 'admin2'] as Level[]) map.removeFeatureState({ source: SRC[lv], id: hovered }, 'hover');
  hovered = null;
  $('#tooltip').classList.add('hidden');
  exHighlight(null);
}
function unitHTML(id: string): string {
  const lvl = state.level;
  const dId = lvl === 'h3' ? hexDeleg[id] : id;
  const d = deleg[dId];
  const data = current!.data.levels[lvl];
  let h = `${names(d.name_fr, d.name_ar)}
    <div class="gov">${t('governorate', { g: nm(d.gov_fr, d.gov_ar) })} · <span dir="${lang === 'ar' ? 'ltr' : 'rtl'}">${lang === 'ar' ? d.gov_fr : d.gov_ar}</span></div>`;
  if (lvl === 'h3') {
    const tr = hexTerrain[id];
    h += `<div class="hexinfo">${t('hex_of_deleg')} · ${tr ? `${TERRAIN_STYLE[tr].glyph} ${L(index.terrain[tr])}` : t('terrain_nodata')}</div>`;
  }
  const sparse = lvl === 'h3' && hexSparse[id];
  const nullText = isLive(state.active) && inland(id, lvl) ? t('no_coast') : sparse ? t('sparse') : t('no_data');
  if (isLens(state.active)) {
    const s = data.score?.[id];
    h += `<div class="score">${defOf(state.active).icon} ${L(defOf(state.active).label)} : <b>${s == null ? nullText : outOf10(s)}</b></div>`;
  }
  const rows = Object.entries(data.metrics).map(([m, vals]) => {
    const meta = index.metrics[m]?.levels[lvl];
    const est = (meta?.estimated ? ` <span class="est">${t('estimated')}</span>` : '')
      + (meta?.from_level ? ` <span class="est lvl">${meta.from_level === 'admin1' ? t('lvl_gov') : t('lvl_deleg')}</span>` : '');
    const on = m === state.metric ? ' class="on"' : '';
    return `<tr${on}><td>${label(m)}</td><td>${vals[id] == null ? nullText : fmt(m, vals[id])}${est}</td></tr>`;
  });
  if (sparse && rows.length && Object.values(data.metrics).some((v) => v[id] == null))
    h += `<div class="hexinfo">${t('sparse_tip', { n: sparseRule.min_pop })}</div>`;
  if (rows.length) h += `<table>${rows.join('')}</table>`;
  h += `<div class="src">${sourcesLine(Object.keys(data.metrics))}</div>`;
  return h;
}
// markers are queried first so they win over the polygon underneath
function hit(point: { x: number; y: number }): { marker?: MapGeoJSONFeature; unit?: MapGeoJSONFeature } {
  const visible = MARKER_LAYERS.filter((l) => map.getLayoutProperty(l, 'visibility') !== 'none');
  const marker = map.queryRenderedFeatures([[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]], { layers: visible })[0];
  if (marker) return { marker };
  return { unit: map.queryRenderedFeatures([point.x, point.y], { layers: [FILL[state.level]] })[0] };
}
function bindHover() {
  const tip = $('#tooltip');
  let tipKey: string | null = null;
  map.on('mousemove', (e) => {
    if (noHover) return; // touch: a tap opens the card instead
    const { marker, unit } = hit(e.point);
    const key = marker ? `${marker.layer.id}:${marker.properties.i}` : unit ? `u:${unit.id}` : null;
    if (!key) {
      clearHover();
      tipKey = null;
      map.getCanvas().style.cursor = '';
      return;
    }
    if (key !== tipKey) {
      tipKey = key;
      if (hovered) map.removeFeatureState({ source: SRC[state.level], id: hovered }, 'hover');
      hovered = null;
      if (unit) {
        hovered = String(unit.id);
        map.setFeatureState({ source: SRC[state.level], id: hovered }, { hover: true });
      }
      exHighlight(unit && state.level === 'admin2' ? String(unit.id) : null);
      tip.innerHTML = marker ? markerHTML(marker.layer.id, Number(marker.properties.i), false) : unitHTML(String(unit!.id));
    }
    tip.classList.remove('hidden');
    const pad = 16, r = tip.getBoundingClientRect();
    const x = e.originalEvent.clientX + pad + r.width > innerWidth ? e.originalEvent.clientX - r.width - pad : e.originalEvent.clientX + pad;
    const y = Math.min(e.originalEvent.clientY + pad, innerHeight - r.height - 8);
    tip.style.transform = `translate(${x}px, ${y}px)`;
    map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseout', () => { clearHover(); tipKey = null; });
  map.on('click', async (e) => {
    const { marker, unit } = hit(e.point);
    if (narrow() && (marker || unit)) setLegendOpen(false);
    if (marker?.layer.id === 'seats') return openGov(Number(marker.properties.i));
    if (marker?.layer.id.startsWith('places-')) return openCard(await cityView(Number(marker.properties.i)));
    if (marker) return openCard(markerHTML(marker.layer.id, Number(marker.properties.i), true));
    if (unit) openUnitCard(String(unit.id));
    if (unit && state.level === 'admin2') exHighlight(String(unit.id), false, true);
  });
}
// unit card (hexagon or delegation) + the advisors of its delegation (advisors.ts, filled asynchronously)
function openUnitCard(id: string) {
  openCard(`${unitHTML(id)}<div class="advisors"></div>`, id);
  const did = state.level === 'h3' ? hexDeleg[id] : id;
  renderAdvisors($('#card .advisors'), {
    index, deleg, label, fmt: (m, v) => fmt(m, v), sources: (ms) => sourcesLine(ms, 'admin2'),
  }, did, advisorFor(state.active));
}
function openCard(html: string, unitId: string | null = null) {
  selected = unitId;
  syncUrl();
  const card = $('#card');
  card.innerHTML = `<button class="close" aria-label="${t('close')}">✕</button>${html}`;
  card.classList.remove('hidden', 'report');
  $('#yields .yd.on')?.classList.remove('on');
  card.querySelector('.close')!.addEventListener('click', closeCard);
}

// ------------------------------------------------------------------ markers: tooltip / card content
const esc = (s: string | null | undefined) => (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
const wd = (qid: string, text: string) => `<a href="https://www.wikidata.org/wiki/${qid}" target="_blank" rel="noopener">${text}</a>`;
const yr = (y: number | null) => (y == null ? '?' : y < 0 ? t('bc', { y: -y }) : String(y));
const lifespan = (b: number | null, d: number | null) => `${yr(b)} – ${yr(d)}`;
const where = (did: string) => (deleg[did]
  ? t('where', { d: nm(deleg[did].name_fr, deleg[did].name_ar), g: nm(deleg[did].gov_fr, deleg[did].gov_ar) }) : '');
// primary name in the UI language's script, the other one beside it
const names = (fr: string, ar: string | null) => {
  const [a, b, bDir] = lang === 'ar' && ar ? [ar, fr, 'ltr'] : [fr, ar, 'rtl'];
  return `<div class="names"><b>${esc(a)}</b>${b && b !== a ? ` <span class="${bDir === 'rtl' ? 'ar' : 'lat'}" dir="${bDir}">${esc(b)}</span>` : ''}</div>`;
};
const govOf = (did: string) => (deleg[did] ? nm(deleg[did].gov_fr, deleg[did].gov_ar) : '');

function markerHTML(layer: string, i: number, full: boolean): string {
  const srcWD = `<div class="src">${t('src_wikidata')}</div>`;
  if (layer === 'wonders') {
    const [qid, fr, ar, , , did] = markers.wonders[i];
    return `<div class="kind">${t('wonder_kind')}</div>${names(fr, ar)}
      <div class="gov">${where(did)}</div>${full ? `<p>${wd(qid, t('wd_link'))}</p>` : ''}${srcWD}`;
  }
  if (layer === 'sites') {
    const [qid, k, fr, ar, , , , did] = markers.sites[i];
    return `<div class="kind">${k === 'r' ? t('site_r') : t('site_h')}</div>${names(fr, ar)}
      <div class="gov">${where(did)}</div>${full ? `<p>${wd(qid, t('wd_link'))}</p>` : ''}${srcWD}`;
  }
  if (layer === 'births') {
    const [, , , did, ppl] = markers.births[i];
    const n = full ? 30 : 6;
    const list = ppl.slice(0, n).map(([qid, fr, ar, b, d]) => `<li>${full ? wd(qid, esc(nm(fr, ar))) : esc(nm(fr, ar))} <span class="yrs">${lifespan(b, d)}</span></li>`).join('');
    return `<div class="kind">${t('people_here')}</div><div class="gov">${where(did)}</div>
      <ul class="people">${list}</ul>${ppl.length > n ? `<p class="note">${t('and_more', { n: ppl.length - n })}${full ? '' : ` ${t('click_list')}`}</p>` : ''}
      <p class="note">${t('people_note')}</p>${srcWD}`;
  }
  if (layer === 'resources') {
    const [k, name, , , did, src] = markers.resources[i];
    const kind = { mine: t('res_mine'), energy: t('res_energy'), phosphate: t('res_phosphate') }[k];
    return `<div class="kind">${kind}</div>${name ? names(name, null) : ''}<div class="gov">${where(did)}</div>
      <div class="src">${t('source', { s: src === 'osm' ? t('src_osm_sites') : t('src_industry') })}</div>`;
  }
  if (layer === 'stations') {
    const [fr, ar, , , did] = transport.stations[i];
    return `<div class="kind">${t('station_kind')}</div>${fr || ar ? names((fr ?? ar)!, ar) : `<div class="names"><b>${t('station_noname')}</b></div>`}
      <div class="gov">${did ? where(did) : ''}</div><div class="src">${t('src_osm')}</div>`;
  }
  if (layer === 'weather') return weatherHTML(i);
  if (layer === 'fires') return fireHTML(i);
  if (layer === 'air') return airHTML(i);
  if (layer === 'seats') return govHTML(i, false);
  const [fr, ar, kind, , , did] = markers.places[i];
  return `<div class="kind">${kind === 'city' ? t('city') : t('town')}</div>${names(fr, ar)}<div class="gov">${where(did)}</div>
    <p class="note">${t('click_city')}</p><div class="src">${t('src_osm')}</div>`;
}
function airHTML(i: number): string {
  const [, fr, ar, , , did] = markers.capitals[i];
  const a = air[i];
  const b = aqiBand(a.aqi), bMax = aqiBand(a.aqiMax24);
  const ug = (v: number | null) => (v == null ? '–' : `${nf(v < 10 ? 1 : 0).format(v)} µg/m³`);
  return `<div class="kind">${t('air_kind', { g: esc(govOf(did)) })}</div>${names(fr, ar)}
    <p><b><i class="aqi" style="background:${b.color}"></i> ${b.text}</b> · ${t('eu_index', { v: a.aqi == null ? '–' : Math.round(a.aqi) })}
    ${a.aqiMax24 == null ? '' : `<br>${t('worst24')} <i class="aqi" style="background:${bMax.color}"></i> ${bMax.text} (${Math.round(a.aqiMax24)})`}</p>
    <table><tr><td>${t('pm25')}</td><td>${ug(a.pm25)}</td></tr><tr><td>${t('pm10')}</td><td>${ug(a.pm10)}</td></tr>
    <tr><td>${t('dust')}</td><td>${ug(a.dust)}</td></tr></table>
    <p class="note">${t('air_note')}</p>
    <div class="src">${t('source', { s: '<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0)' })},
    ${t('air_src', { t: a.time.slice(11, 16) })}</div>`;
}
const tunisTime = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleString(locale, { timeZone: 'Africa/Tunis', ...opts });
function fireHTML(i: number): string {
  const [, , utc, sat, conf, frp, did, fixed] = fires.fires[i];
  const confText = { l: t('conf_l'), n: t('conf_n'), h: t('conf_h') }[conf];
  return `<div class="kind">${fixed ? t('fixed_kind') : t('fire_kind')}</div>
    <div class="names"><b>${tunisTime(utc, { dateStyle: 'full', timeStyle: 'short' })}</b></div><div class="gov">${where(did)}</div>
    <table><tr><td>${t('satellite')}</td><td>VIIRS ${sat === 'N20' ? 'NOAA-20' : sat === 'N21' ? 'NOAA-21' : esc(sat)}</td></tr>
    <tr><td>${t('confidence')}</td><td>${confText ?? esc(conf)}</td></tr>
    <tr><td>${t('frp')}</td><td>${frp == null ? '–' : `${nf(1).format(frp)} MW`}</td></tr></table>
    <p class="note">${fixed ? t('fixed_note') : t('fire_note')}</p>
    <div class="src">${t('fire_src', { a: esc(fires.window[0]), b: esc(fires.window[1]),
      u: tunisTime(fires.generated.replace('Z', ':00Z'), { dateStyle: 'short', timeStyle: 'short' }) })}</div>`;
}
const nf0 = (v: number | null, unit: string) => (v == null ? '–' : `${nf(0).format(v)}${unit}`);
function weatherHTML(i: number): string {
  const [, fr, ar, , , did] = markers.capitals[i];
  const w = weather[i];
  const now = describe(w.code, w.isDay);
  const rows = w.days.map((d, k) => {
    const x = describe(d.code);
    return `<tr><td>${dayName(d.date, k)}</td><td title="${x.text}">${x.icon}</td><td>${nf0(d.tmin, '°')} / ${nf0(d.tmax, '°')}</td>
      <td>${d.rain == null ? '–' : `${nf(d.rain < 10 ? 1 : 0).format(d.rain)} mm`}</td></tr>`;
  }).join('');
  return `<div class="kind">${t('weather_kind', { g: esc(govOf(did)) })}</div>${names(fr, ar)}
    <p><b>${now.icon} ${now.text} · ${nf0(w.temp, ' °C')}</b> · ${t('wind', { v: nf0(w.wind, ' km/h') })}</p>
    <table><tr><th></th><th></th><th>${t('minmax')}</th><th>${t('rain')}</th></tr>${rows}</table>
    <div class="src">${t('source', { s: '<a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>' })}
    ${t('weather_src', { t: w.time.slice(11, 16) })}</div>`;
}
const km = (a: [number, number], b: [number, number]) => {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

// rank among the delegations that have a value (1 = highest; equal values share a rank)
function rankOf(col: (number | null)[], i: number): { r: number; n: number } | null {
  const v = col[i];
  if (v == null) return null;
  const vals = col.filter((x): x is number => x != null);
  return { r: 1 + vals.filter((x) => x > v).length, n: vals.length };
}
// medals only for yield scores (higher = better); indicators get a plain rank "from the highest"
const MEDALS = ['🥇', '🥈', '🥉'];
const rankHi = (rk: { r: number; n: number } | null) => (rk == null ? '' : t('rank_hi', { r: rk.r, n: rk.n }));
const medal = (rk: { r: number; n: number } | null) =>
  rk == null ? '' : `${rk.r <= 3 ? `${MEDALS[rk.r - 1]} ` : ''}${t('gov_rank', { r: rk.r, n: rk.n })}`;
// one figure per age band (colour + size; the table beside it names each band)
const fig = (k: number) => `<svg class="fig f${k}" viewBox="0 0 10 20" aria-hidden="true"><circle cx="5" cy="3.2" r="2.7"/><path d="M1.6 7h6.8l-.9 6.4H6.4L6 20H4l-.4-6.6H2.5z"/></svg>`;
const AGES: [string, string][] = [['age_0_14_share', fig(0)], ['age_15_59_share', fig(1)], ['age_60_plus_share', fig(2)]];
// 20 figures, one per 5 % of residents (largest remainder, so they always add up to 20)
function pictogram(shares: number[]): string {
  const raw = shares.map((x) => x * 20), n = raw.map(Math.floor);
  const order = raw.map((x, k) => [x - n[k], k]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; n.reduce((a, b) => a + b, 0) < 20; k++) n[order[k][1]]++;
  return n.map((c, k) => fig(k).repeat(c)).join('');
}
// the delegation against Tunisia: rates with a national value and a delegation leaderboard, then the age bands;
// "standout" = the one furthest from the national value, in standard deviations across delegations
async function compareHTML(did: string): Promise<{ tiles: string; ages: string; standout: string; metrics: string[] }> {
  const ex = await explorerData();
  const i = ex.units.indexOf(did);
  const rows = [
    ...national.filter((it) => !it.gov_only && natPct(it.metric)).map((it) => ({ m: it.metric, icon: it.icon, nat: it.value })),
    ...AGES.map(([m, icon]) => ({ m, icon, nat: natAges[m] })),
  ].filter((x) => x.nat != null && ex.metrics[x.m]).map((x) => {
    const col = ex.metrics[x.m], v = col[i] ?? null;
    const vals = col.filter((y): y is number => y != null);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
    return { ...x, v, rk: rankOf(col, i), z: v == null || !sd ? 0 : (v - x.nat) / sd };
  });
  const diff = (v: number, nat: number) => {
    const pts = nf(1).format(Math.abs(v - nat) * 100);
    return v > nat ? `▲ ${t('cmp_above', { p: pts })}` : v < nat ? `▼ ${t('cmp_below', { p: pts })}` : t('cmp_same');
  };
  const rates = rows.filter((x) => !AGES.some(([m]) => m === x.m));
  const tiles = rates.map((x) => `<div class="tile"><div class="tl">${x.icon} ${esc(label(x.m))}</div>
    <div class="tv">${natVal(x.m, x.v)}</div><div class="tn">${t('cmp_tn', { v: pct1(x.nat) })}</div>
    ${x.v == null ? '' : `<div class="td">${diff(x.v, x.nat)}</div>`}</div>`).join('');
  const ages = rows.filter((x) => AGES.some(([m]) => m === x.m));
  const agesHTML = ages.every((x) => x.v != null)
    ? `<div class="pg" role="img" aria-label="${esc(ages.map((x) => `${label(x.m)} ${pct1(x.v!)}`).join(', '))}">${pictogram(ages.map((x) => x.v!))}</div>
      <table class="ages">${ages.map((x) => `<tr><td>${x.icon} ${esc(label(x.m))}</td><td><b>${pct1(x.v!)}</b></td>
        <td class="tn">${t('cmp_tn', { v: pct1(x.nat) })}</td></tr>`).join('')}</table><p class="note">${t('pg_note')}</p>`
    : `<p class="note">${t('no_data')}</p>`;
  const top = rows.filter((x) => x.v != null).sort((a, b) => Math.abs(b.z) - Math.abs(a.z))[0];
  const standout = top && Math.abs(top.z) > 0 ? `<div class="standout"><small>${t('standout_h')}</small>
    ${t('standout', { l: `${top.icon} ${esc(label(top.m))}`, v: natVal(top.m, top.v), n: pct1(top.nat), r: rankHi(top.rk) })}
    <details class="method"><summary>${t('nat_method')}</summary><p>${t('standout_note')}</p></details></div>` : '';
  return { tiles, ages: agesHTML, standout, metrics: rows.map((x) => x.m) };
}

// City View: the delegation's yields, nearby wonders & heritage, notable people born in the delegation
async function cityView(i: number): Promise<string> {
  const [fr, ar, kind, lon, lat, did] = markers.places[i];
  const d = deleg[did];
  const lenses = index.lenses.filter((l) => l.available.length && !l.live && !l.client); // live and visitor-weighted lenses have no file
  const [pop, cmp, ex, ...datas] = await Promise.all([getLens('population'), compareHTML(did), explorerData(),
    ...lenses.map((l) => getLens(l.id))]);
  const ei = ex.units.indexOf(did);
  const yields = lenses.map((l, k) => {
    const s = datas[k].levels.admin2.score?.[did];
    const w = s == null ? 0 : Math.round(s * 10);
    return `<tr><td>${l.icon} ${L(l.label)}</td><td><span class="meter"><i style="width:${w}%"></i></span> ${s == null ? t('no_data') : nf(1).format(s)}</td>
      <td class="rk">${ex.scores[l.id] ? medal(rankOf(ex.scores[l.id], ei)) : ''}</td></tr>`;
  }).join('');
  const here: [number, number] = [lon, lat];
  const near = [
    ...markers.wonders.map(([qid, f, a, lo, la]) => ({ qid, f: nm(f, a), icon: '🏛️', d: km(here, [lo, la]), rank: 1e6 })),
    ...markers.sites.map(([qid, k, f, a, lo, la, sl]) => ({ qid, f: nm(f, a), icon: k === 'r' ? '🛐' : '🏺', d: km(here, [lo, la]), rank: sl })),
  ].filter((x) => x.d <= 15).sort((a, b) => b.rank - a.rank || a.d - b.d)
    .filter((x, k, arr) => arr.findIndex((y) => y.qid === x.qid) === k); // a wonder is also a heritage item
  const people = markers.births.filter((b) => b[3] === did).flatMap((b) => b[4]);
  const p = pop.levels.admin2.metrics.population?.[did];
  return `<div class="kind">${kind === 'city' ? t('city_view') : t('town_view')}</div>${names(fr, ar)}
    <div class="gov">${t('deleg_line', { d: nm(d.name_fr, d.name_ar), g: nm(d.gov_fr, d.gov_ar) })}</div>
    <div class="hexinfo">${t('pop_line')} <b>${p == null ? t('no_data') : nf(0).format(p)}</b>
      ${ex.metrics.population ? `<span class="rk">${rankHi(rankOf(ex.metrics.population, ei))}</span>` : ''}</div>
    ${cmp.standout}
    <h4>${t('cmp_h')}</h4><div class="tiles">${cmp.tiles}</div>
    <h4>${t('pg_h')}</h4>${cmp.ages}
    <h4>${t('yields_h')}</h4><table class="yields gov-yields">${yields}</table>
    <h4>${t('heritage_h', { n: near.length })}</h4>
    ${near.length ? `<ul class="people">${near.slice(0, 6).map((x) => `<li>${x.icon} ${wd(x.qid, esc(x.f))} <span class="yrs">${nf(0).format(x.d)} km</span></li>`).join('')}</ul>` : `<p class="note">${t('no_heritage')}</p>`}
    ${people.length ? `<h4>${t('people_h', { n: people.length })}</h4><p class="note">${t('people_note2')}</p><ul class="people">${people.slice(0, 5).map(([qid, f, a, b, dd]) =>
      `<li>${wd(qid, esc(nm(f, a)))} <span class="yrs">${lifespan(b, dd)}</span></li>`).join('')}</ul>` : ''}
    <div class="src">${sourcesLine(cmp.metrics, 'admin2')}</div>
    <div class="src">${t('city_src', { s: sourceName('ins_rgph') })}</div>`;
}
function closeCard() {
  $('#card').classList.add('hidden');
  $('#yields .yd.on')?.classList.remove('on');
  if (selected) { selected = null; syncUrl(); }
}

// ------------------------------------------------------------------ explorer panel (explorer.ts)
function setLegendOpen(open: boolean) {
  legendOpen = open;
  const el = $('#legend');
  el.classList.toggle('folded', !open);
  const b = el.querySelector('.fold');
  if (b) { b.textContent = open ? '▾' : '▴'; b.setAttribute('aria-expanded', String(open)); }
}
function setLevel(lv: Level) {
  if (state.level !== lv) $<HTMLButtonElement>(`#level button[data-level="${lv}"]`).click();
}
function fitDelegation(did: string) {
  fitDelegations([did]);
}
function fitDelegations(dids: string[]) {
  let [w, s, e, n] = [180, 90, -180, -90];
  const walk = (c: unknown): void => {
    if (typeof (c as number[])[0] === 'number') {
      const [x, y] = c as number[];
      [w, s, e, n] = [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)];
    } else (c as unknown[]).forEach(walk);
  };
  for (const did of dids) walk(delegGeom[did].geometry.coordinates);
  // keep the delegation clear of the explorer (inline-start) and the legend (inline-end);
  // on phones, above the card (bottom sheet, up to 55 % of the height)
  const top = $('#topbar').getBoundingClientRect().bottom + 10;
  const side = Math.min($('#explorer').getBoundingClientRect().width + 30, innerWidth / 2);
  const other = Math.min($('#legend').getBoundingClientRect().width + 30, innerWidth / 4);
  const padding = narrow() ? { top, bottom: innerHeight * 0.55 + 10, left: 20, right: 20 }
    : { top, bottom: 40, [rtl ? 'right' : 'left']: side, [rtl ? 'left' : 'right']: other };
  map.fitBounds([[w, s], [e, n]], { maxZoom: 9.5, duration: 600, padding });
}
function hoverDeleg(did: string | null) {
  if (hovered) map.removeFeatureState({ source: SRC[state.level], id: hovered }, 'hover');
  hovered = null;
  if (did && state.level === 'admin2') map.setFeatureState({ source: 'deleg', id: (hovered = did) }, { hover: true });
}
function selectDeleg(did: string) {
  if (narrow()) { closeExplorer(); setLegendOpen(false); }
  setLevel('admin2');
  fitDelegation(did);
  openUnitCard(did);
  exHighlight(did, false, true);
  hoverDeleg(did); // outline it (no hover on touch screens)
}
function explorerCtx(fromCouncil: boolean): ExplorerCtx {
  return {
    index, deleg, fmt, label, sourcesLine,
    unitOf: (m) => (index.metrics[m]?.pct ? '%' : unit(index.metrics[m]?.unit ?? '')),
    onHover: hoverDeleg,
    onSelect: selectDeleg,
    onBack: fromCouncil ? () => { closeExplorer(); openCouncil(); } : undefined,
  };
}
function toggleExplorer() {
  if (explorerOpen()) return closeExplorer();
  closeCouncil();
  if (narrow()) closeCard(); // the explorer covers the screen on phones
  setLevel('admin2'); // the explorer compares delegations
  openExplorer(explorerCtx(false), state.metric === 'score' && !isClient(state.active) ? `score:${state.active}` : state.metric);
}

// ------------------------------------------------------------------ council of advisors (drawer, inline-start side)
const COUNCIL: [Parameters<typeof t>[0], string[]][] = [['cg_daily', ['water', 'health']], ['cg_wealth', ['edu', 'econ']],
  ['cg_land', ['culture', 'climate']]];
const ADV_LENS: Record<string, string> = { water: 'water', health: 'amenities', edu: 'science', econ: 'gold', culture: 'culture', climate: 'climate' };
const tk = (k: string) => t(k as Parameters<typeof t>[0]);
function closeCouncil() {
  $('#council').classList.add('hidden');
  document.body.classList.remove('counselling');
}
function toggleCouncil() {
  if (!$('#council').classList.contains('hidden')) return closeCouncil();
  openCouncil();
}
function openCouncil() {
  closeExplorer();
  if (narrow()) closeCard();
  const el = $('#council');
  const card = (id: string) => {
    const a = ADVISORS.find((x) => x.id === id)!;
    return `<button type="button" class="adv-card" data-a="${id}"><span class="adv-ic">${a.icon}</span>
      <span class="adv-tx"><small>${tk(`adv_role_${id}`)}</small><b>${tk(`adv_${id}`)}</b><span>${tk(`adv_desc_${id}`)}</span></span></button>`;
  };
  el.innerHTML = `<button class="close" aria-label="${t('close')}">✕</button>
    <div class="kind">${t('council_kicker')}</div><h2>${t('council_h')}</h2><p class="note">${t('council_intro')}</p>
    ${COUNCIL.map(([g, ids]) => `<h4>${t(g)}</h4>${ids.map(card).join('')}`).join('')}
    <h4>${t('cg_free')}</h4><button type="button" class="adv-card" data-a=""><span class="adv-ic">📊</span>
      <span class="adv-tx"><b>${t('ex_free_t').replace(/^\S+\s/, '')}</b><span>${t('ex_free_d')}</span></span></button>`;
  el.classList.remove('hidden');
  document.body.classList.add('counselling');
  el.querySelector('.close')!.addEventListener('click', closeCouncil);
  el.querySelectorAll<HTMLButtonElement>('.adv-card').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.a!;
    closeCouncil();
    setLevel('admin2');
    if (!id) return openExplorer(explorerCtx(true), state.metric === 'score' && !isClient(state.active) ? `score:${state.active}` : state.metric);
    const a = ADVISORS.find((x) => x.id === id)!;
    if (ADV_LENS[id] && state.active !== ADV_LENS[id]) selectLens(ADV_LENS[id]);
    // the advisor's first two indicators, as the two axes
    openExplorer(explorerCtx(true), a.facts[0][0], a.facts[1]?.[0]);
  }));
}

// ------------------------------------------------------------------ national yields (top bar) and national reports
// national.json (pipeline/build/national.py): the national value, each governorate's value, a few related figures
type NatItem = { id: string; icon: string; metric: string; source_id: string; lens: string; advisor: string | null; value: number;
  count: number | null; extra: Record<string, number>; gov_only: boolean; gov: Record<string, number | null> };
let national: NatItem[] = [];
let natAges: Record<string, number> = {}; // national shares of the three census age bands
const rep = { id: '', tab: 'gov' as 'gov' | 'deleg', desc: true };
const compact = (v: number, d = 1) => new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: d }).format(v);
const pct1 = (v: number) => `${new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v * 100)} %`;
// "≈ 765 k": counts derived from rates × population, three significant digits
const approx = (v: number) => `≈ ${new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 3 }).format(v)}`;
const natPct = (m: string) => !!index.metrics[m]?.pct;
// top bar: compact value; the report: full value
const natShort = (it: NatItem) => (it.count != null ? compact(it.count) : natPct(it.metric) ? `${nf(0).format(it.value * 100)} %` : compact(it.value));
const natBig = (it: NatItem) => (natPct(it.metric) ? pct1(it.value) : nf(0).format(it.value));
const natVal = (m: string, v: number | null) => (v == null ? t('no_data') : natPct(m) ? pct1(v) : nf(0).format(v));
function buildYields() {
  const el = $('#yields');
  el.setAttribute('aria-label', t('nat_yields'));
  el.innerHTML = national.map((it) => `<button type="button" class="yd" role="listitem" data-id="${it.id}"
    title="${esc(t('nat_tip', { l: it.count != null ? t('nat_x_graduates') : label(it.metric), v: it.count != null ? approx(it.count) : natBig(it) }))}"><span class="ic">${it.icon}</span><b>${natShort(it)}</b></button>`).join('');
  el.querySelectorAll<HTMLButtonElement>('.yd').forEach((b) => b.addEventListener('click', () =>
    (rep.id === b.dataset.id && !$('#card').classList.contains('hidden') ? closeCard() : openReport(b.dataset.id!))));
}
// leaderboard rows: governorates from national.json, delegations from explorer.json; no value = listed last, unranked
async function boardRows(it: NatItem): Promise<{ id: string; name: string; sub: string; v: number | null }[]> {
  if (rep.tab === 'gov') {
    const govName: Record<string, string> = {};
    for (const d of Object.values(deleg)) govName[d.gov] = nm(d.gov_fr, d.gov_ar);
    return Object.entries(it.gov).map(([g, v]) => ({ id: g, name: govName[g] ?? g, sub: '', v }));
  }
  const d = await explorerData();
  const col = d.metrics[it.metric] ?? [];
  return d.units.map((u, i) => ({ id: u, name: nm(deleg[u].name_fr, deleg[u].name_ar), sub: govOf(u), v: col[i] ?? null }));
}
async function openReport(id: string, keep = false) {
  const it = national.find((x) => x.id === id);
  if (!it) return;
  if (!keep) Object.assign(rep, { id, tab: 'gov', desc: true });
  if (it.gov_only) rep.tab = 'gov';
  closeCouncil();
  closeExplorer();
  closeMenus();
  const rows = (await boardRows(it)).sort((a, b) =>
    a.v == null ? (b.v == null ? 0 : 1) : b.v == null ? -1 : rep.desc ? b.v - a.v : a.v - b.v);
  const max = Math.max(...rows.map((r) => Math.abs(r.v ?? 0)), 1e-9);
  const facts = [
    ...(it.count != null ? [t('nat_fact', { l: t('nat_x_graduates'), v: approx(it.count) })] : []),
    ...Object.entries(it.extra).map(([k, v]) => t('nat_fact', index.metrics[k]
      ? { l: esc(label(k)), v: natVal(k, v) } : { l: t(`nat_x_${k}` as Parameters<typeof t>[0]), v: approx(v) })),
  ];
  const adv = it.advisor ? ADVISORS.find((a) => a.id === it.advisor) : null;
  const method = index.metrics[it.metric]?.levels.admin2?.method;
  openCard(`<div class="kind">${t('nat_kicker')}</div><h2 class="rep-h">${it.icon} ${esc(label(it.metric))}</h2>
    <div class="rep-big">${natBig(it)}</div>
    ${facts.length ? `<ul class="rep-facts">${facts.map((f) => `<li>${f}</li>`).join('')}</ul>` : ''}
    <p class="note">${tk(`nat_d_${it.id}`)}</p>
    <div class="rep-ctl"><span class="seg" role="tablist">
      <button type="button" role="tab" data-tab="gov" aria-selected="${rep.tab === 'gov'}">${t('nat_tab_gov')}</button>
      <button type="button" role="tab" data-tab="deleg" aria-selected="${rep.tab === 'deleg'}" ${it.gov_only ? `disabled title="${esc(t('nat_gov_only'))}"` : ''}>${t('nat_tab_deleg')}</button>
    </span><button type="button" class="rep-sort">${rep.desc ? t('nat_high') : t('nat_low')}</button></div>
    ${it.gov_only ? `<p class="note">${t('nat_gov_only')}</p>` : ''}
    <ol class="board">${rows.map((r, i) => `<li><button type="button" data-u="${r.id}">
      <span class="rk">${r.v == null ? '–' : i + 1}</span><span class="nm">${esc(r.name)}${r.sub ? ` <small>${esc(r.sub)}</small>` : ''}</span>
      <span class="bar"><i style="width:${r.v == null ? 0 : Math.round((Math.abs(r.v) / max) * 100)}%"></i></span>
      <span class="v">${natVal(it.metric, r.v)}</span></button></li>`).join('')}</ol>
    <div class="rep-act"><button type="button" class="tb rep-map">${t('nat_map')}</button>
      ${adv ? `<button type="button" class="tb rep-adv">${t('nat_adv', { a: tk(`adv_${adv.id}`) })}</button>` : ''}</div>
    <p class="note">${t('nat_note')}</p>
    ${method ? `<details class="method"><summary>${t('nat_method')}</summary><p>${esc(method)}</p></details>` : ''}
    <div class="src">${sourcesLine([it.metric], 'admin2')}</div>`);
  const card = $('#card');
  card.classList.add('report');
  $(`#yields .yd[data-id="${it.id}"]`)?.classList.add('on');
  card.querySelectorAll<HTMLButtonElement>('.seg button').forEach((b) => b.addEventListener('click', () => {
    rep.tab = b.dataset.tab as 'gov' | 'deleg';
    openReport(it.id, true);
  }));
  card.querySelector('.rep-sort')!.addEventListener('click', () => { rep.desc = !rep.desc; openReport(it.id, true); });
  card.querySelectorAll<HTMLButtonElement>('.board button').forEach((b) => b.addEventListener('click', () => {
    const u = b.dataset.u!;
    if (rep.tab === 'deleg') return selectDeleg(u);
    const i = markers.capitals.findIndex(([g]) => g === u);
    if (i >= 0) openGov(i);
  }));
  card.querySelector('.rep-map')!.addEventListener('click', () => selectLens(it.lens, it.metric));
  card.querySelector('.rep-adv')?.addEventListener('click', () => {
    closeCard();
    setLevel('admin2');
    const y = adv!.facts.map(([m]) => m).find((m) => m !== it.metric);
    openExplorer(explorerCtx(false), it.metric, y);
  });
}

// ------------------------------------------------------------------ minimap (SVG of the delegations + the current view)
const MM = { k: 0, w: 110, h: 0, x0: TUNISIA[0][0], y1: TUNISIA[1][1], cos: Math.cos((34 * Math.PI) / 180) };
const mmXY = ([lon, lat]: number[]) => [(lon - MM.x0) * MM.cos * MM.k, (MM.y1 - lat) * MM.k];
let mmOpen = localStorage.getItem('minimap') !== '0';
function buildMinimap() {
  MM.k = MM.w / ((TUNISIA[1][0] - TUNISIA[0][0]) * MM.cos);
  MM.h = Math.round((TUNISIA[1][1] - TUNISIA[0][1]) * MM.k);
  const ringPath = (ring: number[][]) => `M${ring.map((p) => mmXY(p).map((v) => v.toFixed(1)).join(' ')).join('L')}Z`;
  const paths = Object.entries(delegGeom).map(([did, f]) => {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : (f.geometry as unknown as { coordinates: number[][][][] }).coordinates;
    return `<path data-d="${did}" d="${polys.map((p) => ringPath(p[0])).join('')}"/>`;
  }).join('');
  const box = $('#minimap');
  box.innerHTML = `<button type="button" class="mm-toggle"></button>
    <svg viewBox="0 0 ${MM.w} ${MM.h}" width="${MM.w}" height="${MM.h}" role="img"><title>${t('minimap_tip')}</title>
    <g class="mm-d">${paths}</g><rect class="mm-view"/></svg>`;
  const svg = box.querySelector('svg')!;
  const jump = (e: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * MM.w, y = ((e.clientY - r.top) / r.height) * MM.h;
    map.jumpTo({ center: [MM.x0 + x / (MM.cos * MM.k), MM.y1 - y / MM.k] });
  };
  svg.addEventListener('pointerdown', (e) => { svg.setPointerCapture(e.pointerId); jump(e); });
  svg.addEventListener('pointermove', (e) => { if (svg.hasPointerCapture(e.pointerId)) jump(e); });
  box.querySelector('.mm-toggle')!.addEventListener('click', () => setMinimap(!mmOpen));
  setMinimap(mmOpen);
  map.on('move', minimapView);
  minimapView();
}
function setMinimap(open: boolean) {
  mmOpen = open;
  localStorage.setItem('minimap', open ? '1' : '0');
  const box = $('#minimap');
  box.classList.toggle('closed', !open);
  const b = box.querySelector('.mm-toggle')!;
  b.textContent = open ? '✕' : '🧭';
  b.setAttribute('aria-label', t(open ? 'minimap_hide' : 'minimap_show'));
  (b as HTMLElement).title = t(open ? 'minimap_hide' : 'minimap_show');
}
function minimapView() {
  const rect = document.querySelector<SVGRectElement>('#minimap .mm-view');
  if (!rect) return;
  const b = map.getBounds();
  const [x0, y0] = mmXY([b.getWest(), b.getNorth()]), [x1, y1] = mmXY([b.getEast(), b.getSouth()]);
  const cx0 = Math.max(x0, 1), cy0 = Math.max(y0, 1), cx1 = Math.min(x1, MM.w - 1), cy1 = Math.min(y1, MM.h - 1);
  rect.setAttribute('x', String(cx0));
  rect.setAttribute('y', String(cy0));
  rect.setAttribute('width', String(Math.max(cx1 - cx0, 3)));
  rect.setAttribute('height', String(Math.max(cy1 - cy0, 3)));
}
// delegations in the colours of the lens on screen (its delegation values); terrain: plain land
function paintMinimap() {
  const paths = document.querySelectorAll<SVGPathElement>('#minimap path');
  if (!paths.length || !current) return;
  const lv = current.data.levels.admin2;
  const vals = current.classMode ? null : state.metric === 'score' ? lv?.score : lv?.metrics[state.metric];
  const ramp = rampFor(state.active, state.metric === 'score' ? null : state.metric);
  const present = vals ? Object.values(vals).filter((v): v is number => v != null) : [];
  const norm = state.metric === 'score' ? (v: number) => v / 10 : percentileNormalizer(present);
  paths.forEach((p) => {
    const v = vals?.[p.dataset.d!];
    p.style.fill = !vals ? '#a08c62' : v == null ? NO_DATA : rampColor(ramp, norm(v));
  });
}

// ------------------------------------------------------------------ almanac: about, lenses, governorates, terrain, markers, sources, shortcuts
type AlmSec = 'about' | 'lenses' | 'govs' | 'terrain' | 'markers' | 'sources' | 'keys';
const ALM: AlmSec[] = ['about', 'lenses', 'govs', 'terrain', 'markers', 'sources', 'keys'];
const MARKER_SOURCES: Record<keyof typeof MARKER_GROUPS, string[]> = {
  wonders: ['unesco', 'wikidata'], sites: ['wikidata'], people: ['wikidata'], resources: ['osm', 'industrie_open_data'],
  places: ['osm'], weather: ['open_meteo'], air: ['open_meteo_air'], fires: ['nasa_firms'], roads: ['osm_transport'], rail: ['osm_transport'], govnames: ['cod_ab'],
};
function lensInfoHTML(id: string): string {
  const l = index.lenses.find((x) => x.id === id);
  if (!l || l.live || l.client) return '';
  const wsum = l.available.reduce((a, m) => a + l.weights[m], 0);
  return `<p class="note">${t('indicators', { list: l.available.map((m) =>
    `${label(m)} (${Math.round((l.weights[m] / wsum) * 100)} %, ${t(`scale_${index.metrics[m].scale}`)}${index.metrics[m].higher_is_better ? '' : `, ${t('inverted')}`})`).join(', ') })}${
    l.missing.length ? `<br>${t('not_yet', { list: l.missing.map(planned).join(', ') })}` : ''}</p>`;
}
function almanacSection(s: AlmSec): string {
  const head = `<h2>${tk(`alm_${s}`)}</h2>`;
  if (s === 'about') return `${head}<p>${t('about_p1')}</p><h3>${t('about_h_built')}</h3>
    <p>${t('about_p2', { n: nf(0).format(ids.h3.length) })}</p><p>${t('about_p3')}</p>
    <h3>${t('about_h_controls')}</h3><p>${t('about_p4')}</p><p>${t('about_p5')}</p>
    <p class="note">${t('sources_intro', { n: nf(0).format(index.census_total_2024) })}</p>`;
  if (s === 'lenses') return head + LENS_GROUPS.map(([g, idsG]) => `<h3>${t(g)}</h3>${idsG.filter((id) => index.lenses.some((l) => l.id === id) || index.views.some((v) => v.id === id)).map((id) => {
    const def = defOf(id);
    const metrics = isClient(id) ? CRITERIA.map((c) => c.key) : isLens(id) ? index.lenses.find((l) => l.id === id)!.available : (def as { metrics: string[] }).metrics;
    const info = lensInfoHTML(id) || `<p class="note">${metrics.map(label).join(' · ')}</p>`;
    return `<div class="alm-lens"><div class="alm-lh"><b>${def.icon} ${L(def.label)}</b>${lang === 'ar' ? '' : ` <span class="ar" dir="rtl">${def.label.ar}</span>`}
      <button type="button" class="alm-show" data-l="${id}">${t('alm_show')}</button></div>
      <i class="ramp" style="background:${lensRamp(id)}"></i>${info}<p class="src">${isLive(id) ? t('source', { s: 'Open-Meteo' }) : sourcesLine(metrics.filter((m) => index.metrics[m] || m === COASTAL || m === CULTURE), 'admin2')}</p></div>`;
  }).join('')}`).join('');
  if (s === 'govs') {
    const rows = markers.capitals.map(([gov, , , , , did], i) => ({ i, d: deleg[did], g: govS[gov] }))
      .sort((a, b) => (b.g?.pop ?? 0) - (a.g?.pop ?? 0));
    return `${head}<table class="metrics alm-govs"><thead><tr><th></th><th>${t('th_gov')}</th><th class="num">${t('th_pop24')}</th><th>${t('th_special')}</th></tr></thead><tbody>${
      rows.map(({ i, d, g }, k) => {
        const sp = g?.special ? defOf(g.special) : null;
        return `<tr data-i="${i}"><td class="num">${k + 1}</td><td>${names(d.gov_fr, d.gov_ar)}</td><td class="num">${g?.pop == null ? t('no_data') : nf(0).format(g.pop)}</td>
          <td>${sp ? `${sp.icon} ${L(sp.label)}` : '—'}</td></tr>`;
      }).join('')}</tbody></table>
      <p class="note">${t('gov_method')} ${t('alm_special_note', { k: TOP_QUARTER, n: rows.length })}</p>
      <p class="src">${t('gov_src', { s: sourceName('ins_rgph') })}</p>`;
  }
  if (s === 'terrain') return `${head}<ul class="classes">${Object.entries(TERRAIN_STYLE).map(([k, st]) =>
    `<li><i class="tex" style="background:${st.color} url(${textureURL(k, st.color)}) center / 24px"></i>${st.glyph} ${L(index.terrain[k])}${lang === 'ar' ? '' : ` <span class="ar" dir="rtl">${index.terrain[k].ar}</span>`}</li>`).join('')}</ul>
    <p class="note">${t('terrain_note')}</p>`;
  if (s === 'markers') return `${head}<table class="metrics">${Object.entries(MARKER_GROUPS).map(([k, g]) =>
    `<tr><td>${g.label}</td><td class="src">${MARKER_SOURCES[k as keyof typeof MARKER_GROUPS].map(sourceName).join(' · ')}</td></tr>`).join('')}</table>
    <p class="note">${t('alm_markers_note')}</p>`;
  if (s === 'keys') return `${head}<table class="keys">${KEYS().map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join('')}</table>
    <p class="note">${t('help_note')}</p>`;
  // sources & methods
  const srcHTML = Object.entries(prov.sources).map(([sid, x]) => `
    <section><h3><a href="${x.url}" target="_blank" rel="noopener">${esc(x.name)}</a> <code>${sid}</code></h3>
    <p><b>${t('licence')} :</b> ${esc(x.license)}</p>${x.citation ? `<p><b>${t('citation')} :</b> ${esc(x.citation)}</p>` : ''}
    ${x.notes ? `<p class="note" dir="ltr">${esc(x.notes)}</p>` : ''}<p class="note">${t('accessed', { d: esc(x.accessed) })}</p></section>`).join('');
  const rows = Object.values(index.metrics).flatMap((meta) =>
    Object.entries(meta.levels).map(([lv, x]) => `<tr><td>${L(meta.label)}</td><td>${lv === 'h3' ? t('hexagon') : t('delegation')}</td>
      <td><code>${x!.source_id}</code></td><td>${esc(per(meta.period))}</td><td dir="ltr">${esc(x!.method)}${x!.estimated ? ` <span class="est">${t('estimated')}</span>` : ''}${x!.from_level ? ` <span class="est lvl">${t('upper_level')}</span>` : ''}</td></tr>`));
  return `<h2>${t('sources_title')}</h2>
    <p>${t('sources_intro', { n: nf(0).format(index.census_total_2024) })}</p>
    ${t('sources_lang_note') ? `<p class="note">${t('sources_lang_note')}</p>` : ''}
    ${srcHTML}
    <h2>${t('indicators_h')}</h2>
    <table class="metrics"><thead><tr><th>${t('th_indicator')}</th><th>${t('th_level')}</th><th>${t('th_source')}</th><th>${t('th_period')}</th><th>${t('th_method')}</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <p class="note">${t('generated', { d: esc(prov.generated) })}</p>`;
}
function buildAlmanac() {
  const dlg = $('#almanac') as HTMLDialogElement;
  dlg.innerHTML = `<nav class="alm-nav"><h2>${t('alm_h')}</h2>${ALM.map((s) => `<button type="button" data-s="${s}">${tk(`alm_${s}`)}</button>`).join('')}</nav>
    <div class="alm-body"></div><button class="close" aria-label="${t('close')}">✕</button>`;
  dlg.querySelector('.close')!.addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // backdrop
  dlg.querySelectorAll<HTMLButtonElement>('.alm-nav button').forEach((b) => b.addEventListener('click', () => showAlmanac(b.dataset.s as AlmSec)));
  $('#almanac-btn').addEventListener('click', () => openAlmanac('about'));
  $('#help-btn').addEventListener('click', () => openAlmanac('keys'));
}
function openAlmanac(s: AlmSec) {
  closeMenus();
  const dlg = $('#almanac') as HTMLDialogElement;
  if (!dlg.open) dlg.showModal();
  showAlmanac(s);
}
function showAlmanac(s: AlmSec) {
  const dlg = $('#almanac');
  dlg.querySelectorAll<HTMLButtonElement>('.alm-nav button').forEach((b) => b.classList.toggle('on', b.dataset.s === s));
  const body = dlg.querySelector<HTMLElement>('.alm-body')!;
  body.innerHTML = almanacSection(s);
  body.scrollTop = 0;
  body.querySelectorAll<HTMLButtonElement>('.alm-show').forEach((b) => b.addEventListener('click', () => {
    (dlg as HTMLDialogElement).close();
    selectLens(b.dataset.l!);
  }));
  body.querySelectorAll<HTMLElement>('.alm-govs tbody tr').forEach((tr) => tr.addEventListener('click', () => {
    (dlg as HTMLDialogElement).close();
    openGov(Number(tr.dataset.i));
  }));
}

// ------------------------------------------------------------------ "Où vivre" panel (livability.ts)
function livPanel(): string {
  const rows = CRITERIA.map((c) => {
    const v = livW[c.id];
    return `<div class="liv-row${v === 0 ? ' off' : ''}"><label for="liv-${c.id}">${c.icon} ${t(`liv_${c.id}` as Parameters<typeof t>[0])}</label>
      <input type="range" id="liv-${c.id}" data-c="${c.id}" min="${c.signed ? -3 : 0}" max="3" step="1" value="${v}">
      <span class="liv-w">${weightText(c, v)}</span></div>`;
  }).join('');
  return `<fieldset class="liv"><legend>${t('liv_h')}</legend>${rows}
      <button type="button" id="liv-reset">${t('liv_reset')}</button></fieldset>
    <div id="liv-top"></div>
    <p class="note">${t('liv_note')}</p><p class="note">${t('liv_null')}</p>
    <p class="caveat">${t('liv_missing')}</p>`;
}
function bindLivPanel() {
  const update = (c: (typeof CRITERIA)[number], v: number) => {
    livW[c.id] = v;
    saveWeights(livW);
    const row = $(`#liv-${c.id}`).closest('.liv-row')!;
    row.classList.toggle('off', v === 0);
    row.querySelector('.liv-w')!.textContent = weightText(c, v);
  };
  for (const c of CRITERIA) {
    const input = $<HTMLInputElement>(`#liv-${c.id}`);
    input.addEventListener('input', () => {
      update(c, Number(input.value));
      render(false);
      // the sources line follows the criteria in use (the legend is not rebuilt, so the slider keeps focus)
      $('#legend p.src').innerHTML = sourcesLine(CRITERIA.filter((x) => livW[x.id] !== 0).map((x) => x.key));
    });
  }
  $('#liv-reset').addEventListener('click', () => {
    Object.assign(livW, defaultWeights());
    saveWeights(livW);
    render();
  });
  livTop();
}
function livTop() {
  const box = document.querySelector('#liv-top');
  if (!box || !current) return;
  const sc = current.data.levels.admin2.score ?? {};
  if (!CRITERIA.some((c) => livW[c.id] !== 0)) { box.innerHTML = `<p class="caveat">${t('liv_none')}</p>`; return; }
  const top = Object.entries(sc).filter((e): e is [string, number] => e[1] != null).sort((a, b) => b[1] - a[1]).slice(0, 10);
  box.innerHTML = `<h3>${t('liv_top')}</h3><ol>${top.map(([d, v]) => `<li data-id="${d}"><span>${esc(nm(deleg[d].name_fr, deleg[d].name_ar))}
    <small>${esc(nm(deleg[d].gov_fr, deleg[d].gov_ar))}</small></span><b>${nf(1).format(v)}</b></li>`).join('')}</ol>`;
  box.querySelectorAll<HTMLElement>('li').forEach((li) => {
    li.addEventListener('mouseenter', () => hoverDeleg(li.dataset.id!));
    li.addEventListener('mouseleave', () => hoverDeleg(null));
    li.addEventListener('click', () => selectDeleg(li.dataset.id!));
  });
}

// ------------------------------------------------------------------ address bar (urlstate.ts)
function restoreUrl() {
  const u = readUrl();
  const btn = document.querySelector<HTMLButtonElement>(`#lenses .lens[data-id="${CSS.escape(u.l ?? '')}"]`);
  if (btn && !btn.disabled) state.active = u.l!;
  if (u.lv === 'h3' || u.lv === 'admin2') {
    state.level = u.lv;
    document.querySelectorAll('#level button').forEach((x) => x.classList.toggle('on', (x as HTMLElement).dataset.level === u.lv));
  }
  const opts = metricOptions(state.active);
  state.metric = u.m && opts.includes(u.m) ? u.m : opts[0];
  markActive();
  return u;
}
function syncUrl() {
  if (!rendered) return;
  const c = map.getCenter();
  writeUrl({ l: state.active, m: state.metric === metricOptions(state.active)[0] ? undefined : state.metric,
    lv: state.level === 'h3' ? undefined : state.level, u: selected ?? undefined,
    v: [Number(c.lng.toFixed(4)), Number(c.lat.toFixed(4)), Number(map.getZoom().toFixed(2))] });
}

// ------------------------------------------------------------------ search (search.ts)
let searchFocus = () => {};
function buildSearch() {
  const govs = new Map<string, Entry>();
  const entries: Entry[] = [];
  for (const d of Object.values(deleg)) {
    if (!govs.has(d.gov)) govs.set(d.gov, { kind: 'gov', id: d.gov, fr: d.gov_fr, ar: d.gov_ar, sub: '', kindText: t('k_gov') });
    entries.push({ kind: 'deleg', id: d.id, fr: d.name_fr, ar: d.name_ar, sub: nm(d.gov_fr, d.gov_ar), kindText: t('k_deleg') });
  }
  markers.places.forEach(([fr, ar, kind, , , did], i) =>
    entries.push({ kind: 'place', id: String(i), fr, ar, sub: govOf(did), kindText: kind === 'city' ? t('city') : t('town') }));
  searchFocus = setupSearch($('#search'), [...govs.values(), ...entries], t('search_ph'), t('search_none'),
    (e) => nm(e.fr, e.ar), pickResult).focus;
}
async function pickResult(e: Entry) {
  if (e.kind === 'deleg') return selectDeleg(e.id);
  if (e.kind === 'gov') {
    closeCard();
    return fitDelegations(Object.keys(deleg).filter((d) => deleg[d].gov === e.id));
  }
  const i = Number(e.id);
  const [, , , lon, lat] = markers.places[i];
  if (narrow()) setLegendOpen(false);
  // phones: keep the town above the card (bottom sheet)
  map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 10), duration: 800, offset: [0, narrow() ? -innerHeight * 0.25 : 0] });
  openCard(await cityView(i));
}

// ------------------------------------------------------------------ share (share.ts)
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
function bindShare() {
  const menu = $('#share-menu');
  menu.innerHTML = `<button type="button" data-a="link">${t('share_link')}</button>
    <button type="button" data-a="png">${t('share_png')}</button><p class="note" aria-live="polite"></p>`;
  const note = menu.querySelector('.note')!;
  $('#share-btn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    menu.classList.toggle('hidden');
    note.textContent = '';
    const r = $('#share-btn').getBoundingClientRect();
    menu.style.top = `${r.bottom + 6}px`;
    menu.style.left = `${Math.min(Math.max(8, rtl ? r.left : r.right - 260), innerWidth - 268)}px`;
  });
  addEventListener('click', (ev) => { if (!menu.contains(ev.target as Node)) menu.classList.add('hidden'); });
  menu.querySelector('[data-a="link"]')!.addEventListener('click', async () => {
    syncUrl();
    try {
      await navigator.clipboard.writeText(location.href);
      note.textContent = t('share_copied');
    } catch {
      note.textContent = location.href;
    }
  });
  menu.querySelector('[data-a="png"]')!.addEventListener('click', async () => {
    note.textContent = t('share_making');
    syncUrl();
    const def = defOf(state.active);
    const metrics = isClient(state.active) ? CRITERIA.filter((c) => livW[c.id] !== 0).map((c) => c.key)
      : state.metric === 'score' ? (index.lenses.find((x) => x.id === state.active)?.available ?? []) : [state.metric];
    const blob = await mapPNG(map, {
      title: `TunisiaCiv — ${L(def.label)}`,
      subtitle: `${label(state.metric)} · ${state.level === 'h3' ? t('level_h3') : t('level_admin2')}`,
      ramp: legendScale?.ramp ?? null,
      ticks: legendScale?.ticks ?? [],
      lines: [plain(sourcesLine(metrics)), plain(t('attribution')), location.href],
      rtl,
    });
    download(blob, `tunisiaciv-${state.active}-${state.metric}.png`);
    note.textContent = t('share_done');
  });
}

// ------------------------------------------------------------------ keyboard shortcuts and help
function cycleLens(dir: number) {
  const ok = [...document.querySelectorAll<HTMLButtonElement>('#lenses .lens:not(:disabled)')].map((b) => b.dataset.id!);
  selectLens(ok[(ok.indexOf(state.active) + dir + ok.length) % ok.length]);
}
const KEYS = (): [string, string][] => [['/', t('key_search')], ['L', t('key_lens')], ['⇧ L', t('key_lens_back')],
  ['H', t('key_level')], ['A', t('key_council')], ['E', t('key_explorer')], ['M', t('key_minimap')], ['← ↑ → ↓', t('key_pan')],
  ['+ −', t('key_zoom')], [t('key_esc_k'), t('key_esc')], ['?', t('key_help')]];
function bindKeys() {
  const pan: Record<string, [number, number]> = { ArrowLeft: [-120, 0], ArrowRight: [120, 0], ArrowUp: [0, -120], ArrowDown: [0, 120] };
  addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchFocus(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tgt = e.target as HTMLElement;
    if (tgt.closest('input, select, textarea, [contenteditable]') || document.querySelector('dialog[open]')) return;
    const onMap = tgt === map.getCanvas(); // MapLibre already handles arrows and +/- there
    if (e.key === '/') { e.preventDefault(); searchFocus(); }
    else if (e.key === '?') openAlmanac('keys');
    else if (e.key === 'Escape') { closeCard(); closeExplorer(); closeCouncil(); closeMenus(); $('#share-menu').classList.add('hidden'); }
    else if (e.code === 'KeyL') cycleLens(e.shiftKey ? -1 : 1);
    else if (e.code === 'KeyH') setLevel(state.level === 'h3' ? 'admin2' : 'h3');
    else if (e.code === 'KeyA') toggleCouncil();
    else if (e.code === 'KeyE') toggleExplorer();
    else if (e.code === 'KeyM') setMinimap(!mmOpen);
    else if (onMap) return;
    else if (pan[e.key]) { e.preventDefault(); map.panBy(pan[e.key]); }
    else if (e.key === '+' || e.key === '=') map.zoomIn();
    else if (e.key === '-') map.zoomOut();
  });
}

// static page text and the language switcher
// icon + label; phones show the icon only
function iconLabel(s: string) { const i = s.indexOf(' '); return `${s.slice(0, i)}<span class="bl">${s.slice(i)}</span>`; }
function setupPage() {
  document.title = t('title');
  $('#brand .bt').textContent = t('brand');
  $('#brand').title = 'TunisiaCiv';
  $('#lenses').setAttribute('aria-label', t('lenses_aria'));
  $('#level').setAttribute('aria-label', t('level_aria'));
  $('#level button[data-level="h3"]').textContent = t('hexagons');
  $('#level button[data-level="admin2"]').textContent = t('delegations');
  $('#council-btn').textContent = t('council_btn');
  $('#share-btn').innerHTML = iconLabel(t('share_btn'));
  $('#almanac-btn').innerHTML = iconLabel(t('almanac_btn'));
  for (const [id, k] of [['council-btn', 'council_tip'], ['help-btn', 'help_h'], ['almanac-btn', 'almanac_tip']] as const) {
    $(`#${id}`).title = t(k);
    $(`#${id}`).setAttribute('aria-label', t(k));
  }
  const box = $<HTMLSelectElement>('#lang');
  box.setAttribute('aria-label', t('lang_aria'));
  box.innerHTML = LANGS.map(([l, txt]) => `<option value="${l}" ${l === lang ? 'selected' : ''} lang="${l}">${txt}</option>`).join('');
  box.addEventListener('change', () => box.value !== lang && setLang(box.value as typeof lang));
}
setupPage();

// panels sit below the top bar and above the dock, whose heights depend on the screen width
const placeBelowBar = () => {
  const s = document.documentElement.style;
  s.setProperty('--below-bar', `${$('#topbar').getBoundingClientRect().bottom + 10}px`);
  s.setProperty('--above-dock', `${innerHeight - $('#dock').getBoundingClientRect().top + 8}px`);
};
addEventListener('resize', placeBelowBar);
placeBelowBar();

// fit Tunisia between the top bar, the minimap (inline-start) and the legend (inline-end; bottom sheet on phones)
function fitTunisia() {
  const top = $('#topbar').getBoundingClientRect().bottom + 10;
  const pad = narrow()
    ? { top, bottom: innerHeight - $('#legend').getBoundingClientRect().top + 10, left: 10, right: 10 }
    : { top, bottom: innerHeight - $('#dock').getBoundingClientRect().top + 10,
      [rtl ? 'right' : 'left']: (mmOpen ? $('#minimap').getBoundingClientRect().width : 0) + 30,
      [rtl ? 'left' : 'right']: $('#legend').getBoundingClientRect().width + 40 };
  if (innerHeight - pad.top - pad.bottom > 120) map.fitBounds(TUNISIA, { padding: pad, duration: 0 });
}
// phones: start with the attribution folded to its (i) button (MapLibre opens it until the first interaction)
function foldAttribution() {
  if (!narrow()) return;
  const el = document.querySelector('.maplibregl-ctrl-attrib');
  el?.classList.remove('maplibregl-compact-show');
  el?.removeAttribute('open');
}
init().then((url) => {
  placeBelowBar();
  if (url.v) map.jumpTo({ center: [url.v[0], url.v[1]], zoom: url.v[2] });
  else fitTunisia();
  // a shared link reopens the unit's card, outlined
  if (url.u && ids[state.level].includes(url.u)) {
    openUnitCard(url.u);
    map.setFeatureState({ source: SRC[state.level], id: (hovered = url.u) }, { hover: true });
  }
  foldAttribution();
  map.on('moveend', syncUrl);
  syncUrl();
}).catch((err) => {
  console.error(err);
  $('#legend').innerHTML = `<p class="error">${t('load_error', { e: err.message })}</p>`;
});
