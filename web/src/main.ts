import { Map as MLMap, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type MapGeoJSONFeature } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { cellToBoundary, cellToLatLng } from 'h3-js';
import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Polygon, Point } from 'geojson';
import { FOG, INK, NO_DATA, REVERSED, TERRAIN_STYLE, rampFor } from './colors';
import {
  getJSON, getLens, type Hexes, type Index, type Fires, type LensData, type Level, type Markers, type Provenance, type Values,
} from './data';
import { beachLens, COMFORT, DAYS, fetchBeach, type Beach } from './beach';
import { aqiBand, describe, fetchAir, fetchWeather, type Air, type Weather } from './weather';
import './style.css';

setWorkerUrl(workerUrl);

type DelegProps = { id: string; gov: string; name_fr: string; name_ar: string; gov_fr: string; gov_ar: string };

const state = { level: 'h3' as Level, active: 'terrain', metric: 'terrain', day: 0 };
const SRC: Record<Level, string> = { h3: 'hex', admin2: 'deleg' };
const FILL: Record<Level, string> = { h3: 'hex-fill', admin2: 'deleg-fill' };
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const nf = (d: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d });

let index: Index;
let prov: Provenance;
let deleg: Record<string, DelegProps> = {};
let hexDeleg: Record<string, string> = {};
let hexTerrain: Record<string, string | null> = {};
let hexSparse: Record<string, boolean> = {};
let sparseRule = { min_pop: 100, min_land_km2: 1 };
let markers: Markers;
let ids: Record<Level, string[]> = { h3: [], admin2: [] };
// marker groups shown on the map (toggled in the legend)
const MARKER_GROUPS = {
  wonders: { label: '🏛️ Merveilles (UNESCO)', layers: ['wonders'], on: true },
  sites: { label: '🏺 Patrimoine & sites religieux', layers: ['sites'], on: true },
  people: { label: '⭐ Personnalités (lieu de naissance)', layers: ['births'], on: false },
  resources: { label: '⛏️ Mines, énergie & phosphate', layers: ['resources'], on: true },
  places: { label: '🏙️ Villes', layers: ['places-city', 'places-town'], on: true },
  weather: { label: '🌤️ Météo en direct (chefs-lieux)', layers: ['weather'], on: true },
  air: { label: '🌫️ Qualité de l’air (modèle CAMS)', layers: ['air'], on: true },
  fires: { label: '🔥 Feux détectés par satellite (10 jours)', layers: ['fires'], on: true },
};
let fires: Fires = { generated: '', window: ['', ''], fires: [] };
let weather: Weather[] = [];
let air: Air[] = [];
const MARKER_LAYERS = Object.values(MARKER_GROUPS).flatMap((g) => g.layers);
let current: { data: LensData; values: Values | null; classMode: boolean } | null = null;

// ------------------------------------------------------------------ formatting
function fmt(metric: string, v: number | null | undefined, withUnit = true): string {
  if (v === null || v === undefined || Number.isNaN(v)) return 'aucune donnée';
  const m = index.metrics[metric];
  if (!m) return nf(2).format(v);
  if (m.pct) return `${nf(v < 0.1 ? 1 : 0).format(v * 100)}${withUnit ? ' %' : ''}`;
  const digits = Math.abs(v) >= 100 ? 0 : 1;
  return withUnit ? `${nf(digits).format(v)} ${m.unit}` : nf(digits).format(v);
}
const label = (metric: string) =>
  metric === 'score' ? 'Score' : metric === 'terrain' ? 'Type de terrain'
    : index.metrics[metric]?.label.fr ?? index.planned[metric]?.label.fr ?? metric;
const planned = (metric: string) => `${label(metric)} (phase ${index.planned[metric]?.phase ?? '?'})`;
const sourceName = (sid: string) => prov.sources[sid]?.name ?? sid;
const defOf = (id: string) => index.lenses.find((l) => l.id === id) ?? index.views.find((v) => v.id === id)!;
const isLens = (id: string) => index.lenses.some((l) => l.id === id);
const isLive = (id: string) => index.lenses.some((l) => l.id === id && l.live);
// live "Plage" lens: fetched once per page, on first use; on failure every value stays null (nothing invented)
let beach: Promise<Beach | null> | null = null;
let beachError = '';
let beachData: Beach | null = null;
const inland = (id: string, lvl: Level) => !!beachData && !(id in (lvl === 'h3' ? beachData.hexes : beachData.byDeleg));
async function liveLens(id: string): Promise<LensData> {
  if (!beach) {
    $('#legend').innerHTML = '<p class="note">Chargement des prévisions Open-Meteo…</p>';
    beach = fetchBeach().catch((err) => { console.warn('beach forecast unavailable:', err); beachError = String(err); return null; });
  }
  const b = (beachData = await beach);
  if (!b) return { id, kind: 'lens', levels: { admin2: { score: {}, metrics: {} }, h3: { score: {}, metrics: {} } } };
  return beachLens(b, state.day, index.lenses.find((l) => l.id === id)!.weights);
}

// ------------------------------------------------------------------ map setup
const map = new MLMap({
  container: 'map',
  style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': FOG } }] },
  bounds: [[7.4, 30.1], [11.7, 37.6]],
  fitBoundsOptions: { padding: { top: 90, bottom: 30, left: 30, right: 340 } },
  attributionControl: { compact: true, customAttribution: 'Données : voir 📜 Sources' },
  dragRotate: false,
});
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
  ctx.fillStyle = 'rgba(246, 236, 208, 0.95)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#3d7ea6';
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.font = fe;
  ctx.fillText(icon, 6, h / 2 + 1);
  ctx.font = ft;
  ctx.fillStyle = INK;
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
  ctx.fillStyle = 'rgba(246, 236, 208, 0.95)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#7d6142';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(11, h / 2, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = aqiBand(aqi).color;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(59, 42, 23, 0.6)';
  ctx.stroke();
  ctx.font = ft;
  ctx.fillStyle = INK;
  ctx.textBaseline = 'middle';
  ctx.fillText(t, 20, h / 2 + 1);
  return ctx.getImageData(0, 0, c.width, c.height);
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
  map.addSource('places', { type: 'geojson', data: pointFC(markers.places, ([, , kind, lon, lat], i) => [lon, lat, { i, kind }]) });
  map.addSource('fires', { type: 'geojson', data: pointFC(fires.fires, ([lon, lat, , , , , , f], i) => [lon, lat, { i, f }]) });
  map.addSource('weather', { type: 'geojson', data: pointFC([], () => [0, 0, {}]) }); // filled by loadWeather()
  map.addSource('air', { type: 'geojson', data: pointFC([], () => [0, 0, {}]) }); // filled by loadAir()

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
  map.addLayer({ id: 'places-town', type: 'symbol', source: 'places', minzoom: 8, filter: ['==', ['get', 'kind'], 'town'],
    layout: { 'icon-image': ['concat', 'pl-', ['to-string', ['get', 'i']]], 'icon-anchor': 'top', 'icon-offset': [0, 6] } });
  map.addLayer({ id: 'places-city', type: 'symbol', source: 'places', minzoom: 5.5, filter: ['==', ['get', 'kind'], 'city'],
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
  applyMarkerVisibility();
}
// live air quality (CAMS model via Open-Meteo): one request at page load; on failure the layer stays empty
async function loadAir() {
  try {
    air = await fetchAir(markers.capitals.map(([, , , lon, lat]) => [lon, lat]));
  } catch (err) {
    console.warn('air quality unavailable:', err);
    MARKER_GROUPS.air.label = '🌫️ Qualité de l’air : indisponible';
    const lbl = document.querySelector('.markers input[data-group="air"]')?.parentElement;
    if (lbl) lbl.lastChild!.textContent = ` ${MARKER_GROUPS.air.label}`;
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
    MARKER_GROUPS.weather.label = '🌤️ Météo en direct : indisponible';
    const lbl = document.querySelector('.markers input[data-group="weather"]')?.parentElement;
    if (lbl) lbl.lastChild!.textContent = ` ${MARKER_GROUPS.weather.label}`;
    return;
  }
  weather.forEach((w, i) => map.addImage(`w-${i}`, weatherImage(describe(w.code, w.isDay).icon, w.temp), { pixelRatio: 2 }));
  (map.getSource('weather') as GeoJSONSource).setData(
    pointFC(markers.capitals, ([, , , lon, lat], i) => [lon, lat, { i }]));
}
function applyMarkerVisibility() {
  for (const g of Object.values(MARKER_GROUPS))
    for (const l of g.layers) map.setLayoutProperty(l, 'visibility', g.on ? 'visible' : 'none');
}

async function init() {
  const [idx, hexes, topo, pv, mk] = await Promise.all([
    getJSON<Index>('index.json'),
    getJSON<Hexes>('geo/hexes.json'),
    getJSON<Topology<{ delegations: GeometryCollection<DelegProps> }>>('geo/delegations.topo.json'),
    getJSON<Provenance>('provenance.json'),
    getJSON<Markers>('markers.json'),
    // refreshed daily by the GitHub Action; if missing the layer is empty and says so
    getJSON<Fires>('live/fires.json').then((f) => (fires = f)).catch(() => {
      MARKER_GROUPS.fires.label = '🔥 Feux détectés : données indisponibles';
    }),
  ]);
  index = idx;
  prov = pv;
  markers = mk;
  sparseRule = hexes.sparse_rule;
  const obj = topo.objects.delegations;
  const delegFC = feature(topo, obj) as unknown as FeatureCollection<Polygon, DelegProps>;
  delegFC.features.forEach((f) => (deleg[f.properties.id] = f.properties));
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

  map.addLayer({ id: 'outline-glow', type: 'line', source: 'outline',
    paint: { 'line-color': '#f3e3b8', 'line-width': 10, 'line-blur': 8, 'line-opacity': 0.55 } });
  map.addLayer({ id: 'deleg-fill', type: 'fill', source: 'deleg', paint: { 'fill-color': NO_DATA, 'fill-opacity': 0.95 } });
  map.addLayer({ id: 'hex-fill', type: 'fill', source: 'hex', paint: { 'fill-color': NO_DATA, 'fill-opacity': 0.95 } });
  // hatching over sparse hexes whose current value is null by design (feature-state 'sp')
  map.addImage('hatch', hatchImage(), { pixelRatio: 2 });
  map.addLayer({ id: 'hex-sparse', type: 'fill', source: 'hex',
    paint: { 'fill-pattern': 'hatch', 'fill-opacity': ['case', ['boolean', ['feature-state', 'sp'], false], 1, 0] } });
  map.addLayer({ id: 'hex-line', type: 'line', source: 'hex',
    paint: { 'line-color': INK, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.12, 9, 0.35], 'line-width': 0.6 } });
  map.addLayer({ id: 'deleg-line', type: 'line', source: 'deleg-lines',
    paint: { 'line-color': INK, 'line-opacity': 0.45, 'line-width': 0.7, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'gov-line', type: 'line', source: 'gov-lines', paint: { 'line-color': INK, 'line-width': 1.6, 'line-opacity': 0.8 } });
  map.addLayer({ id: 'outline-line', type: 'line', source: 'outline', paint: { 'line-color': INK, 'line-width': 2.2 } });
  map.addLayer({ id: 'glyphs', type: 'symbol', source: 'hexpts', minzoom: 7,
    layout: { 'icon-image': ['concat', 't-', ['get', 't']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 7, 0.45, 10, 1],
      'icon-allow-overlap': true } });
  for (const lv of ['h3', 'admin2'] as Level[]) {
    map.addLayer({ id: `${SRC[lv]}-hover`, type: 'line', source: SRC[lv],
      paint: { 'line-color': '#fff6d8', 'line-width': 3,
        'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0] } });
  }
  addMarkerLayers();
  loadWeather();
  loadAir();

  buildLensBar();
  bindLevel();
  bindHover();
  buildSources();
  await render();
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

async function render() {
  const data = isLive(state.active) ? await liveLens(state.active) : await getLens(state.active);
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

  let breaks: number[] = [];
  if (classMode) {
    const m: unknown[] = ['match', ['get', 't']];
    for (const [t, s] of Object.entries(TERRAIN_STYLE)) m.push(t, s.color);
    m.push(NO_DATA);
    map.setPaintProperty('hex-fill', 'fill-color', m as ExpressionSpecification);
    for (const id of ids.h3) map.setFeatureState({ source: 'hex', id }, { sp: false });
  } else {
    const present = Object.values(values!).filter((v): v is number => v !== null);
    const norm = state.metric === 'score' ? (v: number) => v / 10 : percentileNormalizer(present);
    if (state.metric !== 'score') breaks = quantiles(present);
    for (const id of ids[state.level]) {
      const v = values![id];
      const isNull = v === null || v === undefined;
      map.setFeatureState({ source: src, id }, { v: isNull ? null : norm(v),
        sp: state.level === 'h3' && isNull && hexSparse[id] && !isLive(state.active) });
    }
    const interp: unknown[] = ['interpolate', ['linear'], ['feature-state', 'v']];
    ramp.forEach((c, i) => interp.push(i / (ramp.length - 1), c));
    map.setPaintProperty(FILL[state.level], 'fill-color',
      ['case', ['==', ['typeof', ['feature-state', 'v']], 'number'], interp, NO_DATA] as unknown as ExpressionSpecification);
  }
  await renderLegend(ramp, breaks);
}

// ------------------------------------------------------------------ UI: lens bar, level, legend
function buildLensBar() {
  const nav = $('#lenses');
  const items = [...index.views.map((v) => ({ ...v, kind: 'view' as const, ok: true, missing: [] as string[] })),
    ...index.lenses.map((l) => ({ ...l, kind: 'lens' as const, ok: l.available.length > 0 }))];
  for (const it of items) {
    const b = document.createElement('button');
    b.className = `lens ${it.kind}`;
    b.dataset.id = it.id;
    b.innerHTML = `<span class="ic">${it.icon}</span><span class="lb">${it.label.fr}</span>`;
    if (!it.ok) {
      b.disabled = true;
      const hold = 'hold_until_phase' in it ? it.hold_until_phase : null;
      b.title = hold ? `Bientôt (phase ${hold}) — en attente de données plus complètes`
        : `Bientôt — données à venir : ${it.missing.map(planned).join(', ')}`;
      b.innerHTML += '<span class="soon">bientôt</span>';
    } else {
      b.title = `${it.label.fr} · ${it.label.ar}`;
    }
    b.addEventListener('click', () => selectLens(it.id));
    nav.appendChild(b);
  }
  markActive();
}
function markActive() {
  document.querySelectorAll<HTMLButtonElement>('#lenses .lens').forEach((b) => b.classList.toggle('on', b.dataset.id === state.active));
}
function metricOptions(id: string): string[] {
  if (isLens(id)) return ['score', ...index.lenses.find((l) => l.id === id)!.available];
  const ms = index.views.find((v) => v.id === id)!.metrics;
  return id === 'terrain' && state.level === 'h3' ? ['terrain', ...ms] : ms;
}
function selectLens(id: string) {
  state.active = id;
  state.metric = metricOptions(id)[0];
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

async function renderLegend(ramp: string[], breaks: number[]) {
  const def = defOf(state.active);
  const el = $('#legend');
  const opts = metricOptions(state.active);
  const select = opts.length > 1
    ? `<select id="metric">${opts.map((m) => `<option value="${m}" ${m === state.metric ? 'selected' : ''}>${label(m)}</option>`).join('')}</select>`
    : `<div class="metric-name">${label(state.metric)}</div>`;
  let body = '';
  if (current!.classMode) {
    body = `<ul class="classes">${Object.entries(TERRAIN_STYLE).map(([t, s]) =>
      `<li><i style="background:${s.color}"></i>${s.glyph} ${index.terrain[t].fr} <span class="ar" dir="rtl">${index.terrain[t].ar}</span></li>`).join('')}</ul>
      <p class="note">Classement par règles (altitude, pente, couvert ESA, pluie CHIRPS) — voir 📜 Sources.</p>`;
  } else {
    const grad = `linear-gradient(90deg, ${ramp.join(',')})`;
    const ticks = state.metric === 'score'
      ? ['0', '2,5', '5', '7,5', '10']
      : breaks.map((b) => fmt(state.metric, b, false));
    body = `<div class="bar" style="background:${grad}"></div>
      <div class="ticks">${ticks.map((t) => `<span>${t}</span>`).join('')}</div>
      ${state.metric !== 'score' ? `<div class="unit">${index.metrics[state.metric].pct ? '%' : index.metrics[state.metric].unit}</div>` : ''}
      <p class="note">${state.metric === 'score' && isLive(state.active) ? ''
        : state.metric === 'score'
        ? 'Score 0–10 = moyenne pondérée des composantes (10 = le plus élevé). Chaque composante est soit un rang centile parmi les unités tunisiennes, soit la valeur rapportée au 99<sup>e</sup> centile (échelle linéaire, ou logarithmique pour les comptages) : 0 = rien.'
        : `Couleurs par quantiles (min, Q1, médiane, Q3, max) : les valeurs extrêmes n’écrasent pas la carte.${
          REVERSED.has(state.metric) ? ({ poverty_rate: ' Plus foncé = moins de pauvreté.', wave_height: ' Plus foncé = mer plus calme.' }[state.metric] ?? ' Plus foncé = plus proche.') : ''}`}</p>`;
  }
  const shown = state.metric === 'score' ? (index.lenses.find((x) => x.id === state.active)?.available ?? []) : [state.metric];
  let lensInfo = '';
  if (isLens(state.active)) {
    const l = index.lenses.find((x) => x.id === state.active)!;
    const wsum = l.available.reduce((a, m) => a + l.weights[m], 0);
    lensInfo = `<p class="note">Indicateurs (poids effectif, échelle) : ${l.available.map((m) =>
      `${label(m)} (${Math.round((l.weights[m] / wsum) * 100)} %, ${SCALE_FR[index.metrics[m].scale]}${index.metrics[m].higher_is_better ? '' : ', inversé'})`).join(', ')}${
      l.missing.length ? `<br><b>Pas encore de données</b> (exclu du score) : ${l.missing.map(planned).join(', ')}` : ''}</p>`;
  }
  const live = isLive(state.active);
  if (live) lensInfo = await beachInfo();
  const caveats = caveatsFor(shown);
  const sparse = !live && state.level === 'h3' && !current!.classMode && ids.h3.some((h) => hexSparse[h] && current!.values![h] == null);
  el.innerHTML = `<h2>${def.icon} ${def.label.fr} <span class="ar" dir="rtl">${def.label.ar}</span></h2>
    ${live ? await daySelect() : ''}${select}${body}${lensInfo}${caveats}
    <div class="nodata"><i style="background:${NO_DATA}"></i> ${live && beachData ? 'pas de littoral' : 'aucune donnée'}</div>
    ${sparse ? `<div class="nodata"><i class="hatch"></i> peu habité (&lt; ${sparseRule.min_pop} hab.) : mesure par habitant non calculée</div>` : ''}
    <p class="src">${sourcesLine(shown)}</p>
    <p class="lvl">${state.level === 'h3' ? 'Hexagones H3 (~36 km²)' : '264 délégations (COD-AB 2022)'}</p>
    <fieldset class="markers"><legend>Marqueurs</legend>${Object.entries(MARKER_GROUPS).map(([k, g]) =>
      `<label><input type="checkbox" data-group="${k}" ${g.on ? 'checked' : ''}> ${g.label}</label>`).join('')}</fieldset>`;
  $('#metric')?.addEventListener('change', (e) => {
    state.metric = (e.target as HTMLSelectElement).value;
    render();
  });
  $('#day')?.addEventListener('change', (e) => {
    state.day = Number((e.target as HTMLSelectElement).value);
    render();
  });
  el.querySelectorAll<HTMLInputElement>('.markers input').forEach((cb) => cb.addEventListener('change', () => {
    MARKER_GROUPS[cb.dataset.group as keyof typeof MARKER_GROUPS].on = cb.checked;
    applyMarkerVisibility();
  }));
}
const SCALE_FR = { percentile: 'centile', linear: 'linéaire', log: 'log' } as const;
const dayName = (date: string, k: number) => (k === 0 ? 'Aujourd’hui' : k === 1 ? 'Demain'
  : new Date(`${date}T12:00`).toLocaleDateString('fr-FR', { weekday: 'long' }).replace(/^./, (c) => c.toUpperCase()));
async function daySelect(): Promise<string> {
  const b = await beach;
  if (!b) return '';
  return `<select id="day">${b.dates.slice(0, DAYS).map((d, k) => `<option value="${k}" ${k === state.day ? 'selected' : ''}>${
    dayName(d, k)} · ${new Date(`${d}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</option>`).join('')}</select>`;
}
// how the live beach score is made (absolute comfort scale, not a ranking)
async function beachInfo(): Promise<string> {
  const b = await beach;
  if (!b) return `<p class="caveat">⚠️ Prévisions Open-Meteo indisponibles pour le moment (${esc(beachError)}) : aucune valeur affichée.</p>`;
  const l = index.lenses.find((x) => x.id === state.active)!;
  const wsum = Object.values(l.weights).reduce((a, w) => a + w, 0);
  const rule = { sea_temperature: 'mer 18 °C → 0, 24 °C → 1', wave_height: 'vagues 0,5 m → 1, 2 m → 0',
    air_temperature_max: 'air max. 20 °C → 0, 27–33 °C → 1, 40 °C → 0' } as Record<keyof typeof COMFORT, string>;
  return `<p class="note">Score 0–10 sur une échelle <b>absolue</b> de confort (pas un classement) : moyenne géométrique
    pondérée de ${Object.entries(l.weights).map(([m, w]) => `${label(m)} (${Math.round((w / wsum) * 100)} %)`).join(', ')}.
    Seuils : ${Object.values(rule).join(' ; ')}. Un critère à 0 met la journée à 0. Seuils choisis par TunisiaCiv.</p>
    <p class="note">Mer : point de grille du modèle le plus proche du littoral de chaque délégation (${nf(0).format(b.snapKm.median)} km
    en médiane, jusqu’à ${nf(0).format(b.snapKm.max)} km) : une valeur de large, pas celle d’une plage précise.</p>`;
}
// data-quality caveats for the metrics on screen (sources that only count what is documented)
function caveatsFor(metrics: string[]): string {
  const sids = new Set(metrics.map((m) => index.metrics[m]?.levels[state.level]?.source_id));
  const out: string[] = [];
  if (sids.has('osm') || sids.has('osm_access'))
    out.push('OpenStreetMap ne compte que ce qui est cartographié : les comptages sont des minimums et les distances peuvent être surestimées là où la carte est incomplète.');
  if (sids.has('wikidata')) out.push('Wikidata : sites documentés dans Wikidata, pas un inventaire officiel.');
  return out.map((t) => `<p class="caveat">⚠️ ${t}</p>`).join('');
}
function sourcesLine(metrics: string[]): string {
  const parts = new Set<string>();
  for (const m of metrics) {
    if (m === 'terrain') { parts.add('Copernicus DEM, ESA WorldCover, CHIRPS'); continue; }
    const meta = index.metrics[m]?.levels[state.level];
    if (meta) parts.add(`${sourceName(meta.source_id)} (${index.metrics[m].period})${meta.estimated ? ' — estimé' : ''}${
      meta.from_level ? ` — valeur ${meta.from_level === 'admin1' ? 'du gouvernorat' : 'de la délégation'}` : ''}`);
  }
  return parts.size ? `Source : ${[...parts].join(' · ')}` : '';
}

// ------------------------------------------------------------------ tooltip + card
let hovered: string | null = null;
function clearHover() {
  if (hovered) for (const lv of ['h3', 'admin2'] as Level[]) map.removeFeatureState({ source: SRC[lv], id: hovered }, 'hover');
  hovered = null;
  $('#tooltip').classList.add('hidden');
}
function unitHTML(id: string): string {
  const lvl = state.level;
  const dId = lvl === 'h3' ? hexDeleg[id] : id;
  const d = deleg[dId];
  const data = current!.data.levels[lvl];
  let h = `<div class="names"><b>${d.name_fr}</b> <span class="ar" dir="rtl">${d.name_ar}</span></div>
    <div class="gov">Gouvernorat ${d.gov_fr} · <span dir="rtl">${d.gov_ar}</span></div>`;
  if (lvl === 'h3') {
    const t = hexTerrain[id];
    h += `<div class="hexinfo">Hexagone de la délégation · ${t ? `${TERRAIN_STYLE[t].glyph} ${index.terrain[t].fr}` : 'terrain : aucune donnée'}</div>`;
  }
  const sparse = lvl === 'h3' && hexSparse[id];
  const nullText = isLive(state.active) && inland(id, lvl) ? 'pas de littoral' : sparse ? 'peu habité' : 'aucune donnée';
  if (isLens(state.active)) {
    const s = data.score?.[id];
    h += `<div class="score">${defOf(state.active).icon} ${defOf(state.active).label.fr} : <b>${s == null ? nullText : `${nf(1).format(s)} / 10`}</b></div>`;
  }
  const rows = Object.entries(data.metrics).map(([m, vals]) => {
    const meta = index.metrics[m]?.levels[lvl];
    const est = (meta?.estimated ? ' <span class="est">estimé</span>' : '')
      + (meta?.from_level ? ` <span class="est lvl">${meta.from_level === 'admin1' ? 'gouvernorat' : 'délégation'}</span>` : '');
    const on = m === state.metric ? ' class="on"' : '';
    return `<tr${on}><td>${label(m)}</td><td>${vals[id] == null ? nullText : fmt(m, vals[id])}${est}</td></tr>`;
  });
  if (sparse && rows.length && Object.values(data.metrics).some((v) => v[id] == null))
    h += `<div class="hexinfo">Moins de ${sparseRule.min_pop} habitants estimés (ou fragment côtier) : les mesures par habitant ne sont pas calculées.</div>`;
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
    if (marker?.layer.id.startsWith('places-')) return openCard(await cityView(Number(marker.properties.i)));
    if (marker) return openCard(markerHTML(marker.layer.id, Number(marker.properties.i), true));
    if (unit) openCard(unitHTML(String(unit.id)));
  });
}
function openCard(html: string) {
  const card = $('#card');
  card.innerHTML = `<button class="close" aria-label="Fermer">✕</button>${html}`;
  card.classList.remove('hidden');
  card.querySelector('.close')!.addEventListener('click', closeCard);
}

// ------------------------------------------------------------------ markers: tooltip / card content
const esc = (s: string | null | undefined) => (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
const wd = (qid: string, text: string) => `<a href="https://www.wikidata.org/wiki/${qid}" target="_blank" rel="noopener">${text}</a>`;
const yr = (y: number | null) => (y == null ? '?' : y < 0 ? `${-y} av. J.-C.` : String(y));
const lifespan = (b: number | null, d: number | null) => `${yr(b)} – ${yr(d)}`;
const where = (did: string) => (deleg[did] ? `${deleg[did].name_fr} · gouvernorat ${deleg[did].gov_fr}` : '');
const names = (fr: string, ar: string | null) =>
  `<div class="names"><b>${esc(fr)}</b>${ar && ar !== fr ? ` <span class="ar" dir="rtl">${esc(ar)}</span>` : ''}</div>`;

function markerHTML(layer: string, i: number, full: boolean): string {
  const srcWD = '<div class="src">Source : Wikidata (CC0)</div>';
  if (layer === 'wonders') {
    const [qid, fr, ar, , , did] = markers.wonders[i];
    return `<div class="kind">🏛️ Merveille — patrimoine mondial de l’UNESCO</div>${names(fr, ar)}
      <div class="gov">${where(did)}</div>${full ? `<p>${wd(qid, 'Fiche Wikidata ↗')}</p>` : ''}${srcWD}`;
  }
  if (layer === 'sites') {
    const [qid, k, fr, ar, , , , did] = markers.sites[i];
    return `<div class="kind">${k === 'r' ? '🛐 Site religieux historique' : '🏺 Site patrimonial'}</div>${names(fr, ar)}
      <div class="gov">${where(did)}</div>${full ? `<p>${wd(qid, 'Fiche Wikidata ↗')}</p>` : ''}${srcWD}`;
  }
  if (layer === 'births') {
    const [, , , did, ppl] = markers.births[i];
    const n = full ? 30 : 6;
    const list = ppl.slice(0, n).map(([qid, fr, , b, d]) => `<li>${full ? wd(qid, esc(fr)) : esc(fr)} <span class="yrs">${lifespan(b, d)}</span></li>`).join('');
    return `<div class="kind">⭐ Personnalités nées ici</div><div class="gov">${where(did)}</div>
      <ul class="people">${list}</ul>${ppl.length > n ? `<p class="note">… et ${ppl.length - n} autres${full ? '' : ' (cliquer pour la liste)'}</p>` : ''}
      <p class="note">Personnes décédées, nées à cet endroit selon Wikidata ; classées par nombre d’articles Wikipédia.</p>${srcWD}`;
  }
  if (layer === 'resources') {
    const [k, name, , , did, src] = markers.resources[i];
    const kind = { mine: '⛏️ Mine ou carrière', energy: '⚡ Site énergétique (centrale, puits, raffinerie)', phosphate: '🏭 Usine de transformation du phosphate' }[k];
    return `<div class="kind">${kind}</div>${name ? names(name, null) : ''}<div class="gov">${where(did)}</div>
      <div class="src">Source : ${src === 'osm' ? 'OpenStreetMap (ODbL) — sites cartographiés seulement' : 'Ministère de l’Industrie, des Mines et de l’Énergie (data.gov.tn)'}</div>`;
  }
  if (layer === 'weather') return weatherHTML(i);
  if (layer === 'fires') return fireHTML(i);
  if (layer === 'air') return airHTML(i);
  const [fr, ar, kind, , , did] = markers.places[i];
  return `<div class="kind">${kind === 'city' ? '🏙️ Ville' : '🏘️ Localité'}</div>${names(fr, ar)}<div class="gov">${where(did)}</div>
    <p class="note">Cliquer pour la vue de la ville.</p><div class="src">Source : OpenStreetMap (ODbL)</div>`;
}
function airHTML(i: number): string {
  const [, fr, ar, , , did] = markers.capitals[i];
  const a = air[i];
  const b = aqiBand(a.aqi), bMax = aqiBand(a.aqiMax24);
  const ug = (v: number | null) => (v == null ? '–' : `${nf(v < 10 ? 1 : 0).format(v)} µg/m³`);
  return `<div class="kind">🌫️ Qualité de l’air — chef-lieu du gouvernorat ${esc(deleg[did]?.gov_fr)}</div>${names(fr, ar)}
    <p><b><i class="aqi" style="background:${b.color}"></i> ${b.text}</b> · indice européen ${a.aqi == null ? '–' : Math.round(a.aqi)}
    ${a.aqiMax24 == null ? '' : `<br>Pire heure prévue dans les 24 h : <i class="aqi" style="background:${bMax.color}"></i> ${bMax.text} (${Math.round(a.aqiMax24)})`}</p>
    <table><tr><td>Particules fines PM2.5</td><td>${ug(a.pm25)}</td></tr><tr><td>Particules PM10</td><td>${ug(a.pm10)}</td></tr>
    <tr><td>Poussière (désert)</td><td>${ug(a.dust)}</td></tr></table>
    <p class="note">Estimation d’un modèle (grille d’environ 10 km), <b>pas une mesure</b> : aucune station tunisienne ne publie
    actuellement ses mesures sur OpenAQ. Indice de l’Agence européenne pour l’environnement : 0–20 bon, 20–40 correct, 40–60 moyen,
    60–80 médiocre, 80–100 très médiocre.</p>
    <div class="src">Source : <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0),
    modèle Copernicus CAMS Europe — heure locale ${a.time.slice(11, 16)}</div>`;
}
const tunisTime = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Tunis', ...opts });
function fireHTML(i: number): string {
  const [, , utc, sat, conf, frp, did, fixed] = fires.fires[i];
  const confFr = { l: 'faible', n: 'nominale', h: 'élevée' }[conf];
  return `<div class="kind">${fixed ? '♨️ Source de chaleur fixe probable (torchère, usine)' : '🔥 Feu probable — détection satellite'}</div>
    <div class="names"><b>${tunisTime(utc, { dateStyle: 'full', timeStyle: 'short' })}</b></div><div class="gov">${where(did)}</div>
    <table><tr><td>Satellite</td><td>VIIRS ${sat === 'N20' ? 'NOAA-20' : sat === 'N21' ? 'NOAA-21' : esc(sat)}</td></tr>
    <tr><td>Confiance</td><td>${confFr ?? esc(conf)}</td></tr>
    <tr><td>Puissance radiative</td><td>${frp == null ? '–' : `${nf(1).format(frp)} MW`}</td></tr></table>
    <p class="note">${fixed
      ? 'À moins de 1 km d’un point que la NASA classe comme source de chaleur fixe (archive VIIRS d’un an) : probablement pas un incendie.'
      : 'Point chaud de 375 m détecté par satellite : feu de végétation, agricole ou de déchets. Toutes les détections ne sont pas des incendies, et un feu masqué par les nuages ou passé entre deux survols n’apparaît pas.'}</p>
    <div class="src">Source : NASA FIRMS (VIIRS, ${esc(fires.window[0])} → ${esc(fires.window[1])}), mis à jour le
    ${tunisTime(fires.generated.replace('Z', ':00Z'), { dateStyle: 'short', timeStyle: 'short' })}</div>`;
}
const nf0 = (v: number | null, unit: string) => (v == null ? '–' : `${nf(0).format(v)}${unit}`);
function weatherHTML(i: number): string {
  const [, fr, ar, , , did] = markers.capitals[i];
  const w = weather[i];
  const now = describe(w.code, w.isDay);
  const day = (date: string, k: number) => (k === 0 ? 'Aujourd’hui' : k === 1 ? 'Demain'
    : new Date(`${date}T12:00`).toLocaleDateString('fr-FR', { weekday: 'long' }).replace(/^./, (c) => c.toUpperCase()));
  const rows = w.days.map((d, k) => {
    const x = describe(d.code);
    return `<tr><td>${day(d.date, k)}</td><td title="${x.text}">${x.icon}</td><td>${nf0(d.tmin, '°')} / ${nf0(d.tmax, '°')}</td>
      <td>${d.rain == null ? '–' : `${nf(d.rain < 10 ? 1 : 0).format(d.rain)} mm`}</td></tr>`;
  }).join('');
  return `<div class="kind">🌤️ Météo en direct — chef-lieu du gouvernorat ${esc(deleg[did]?.gov_fr)}</div>${names(fr, ar)}
    <p><b>${now.icon} ${now.text} · ${nf0(w.temp, ' °C')}</b> · vent ${nf0(w.wind, ' km/h')}</p>
    <table><tr><th></th><th></th><th>min / max</th><th>pluie</th></tr>${rows}</table>
    <div class="src">Source : <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>
    (CC BY 4.0) — prévision de modèles météo, heure locale ${w.time.slice(11, 16)}</div>`;
}
const km = (a: [number, number], b: [number, number]) => {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

// City View: the delegation's yields, nearby wonders & heritage, notable people born in the delegation
async function cityView(i: number): Promise<string> {
  const [fr, ar, kind, lon, lat, did] = markers.places[i];
  const d = deleg[did];
  const lenses = index.lenses.filter((l) => l.available.length && !l.live);
  const [pop, ...datas] = await Promise.all([getLens('population'), ...lenses.map((l) => getLens(l.id))]);
  const yields = lenses.map((l, k) => {
    const s = datas[k].levels.admin2.score?.[did];
    const w = s == null ? 0 : Math.round(s * 10);
    return `<tr><td>${l.icon} ${l.label.fr}</td><td><span class="meter"><i style="width:${w}%"></i></span> ${s == null ? 'aucune donnée' : nf(1).format(s)}</td></tr>`;
  }).join('');
  const here: [number, number] = [lon, lat];
  const near = [
    ...markers.wonders.map(([qid, f, , lo, la]) => ({ qid, f, icon: '🏛️', d: km(here, [lo, la]), rank: 1e6 })),
    ...markers.sites.map(([qid, k, f, , lo, la, sl]) => ({ qid, f, icon: k === 'r' ? '🛐' : '🏺', d: km(here, [lo, la]), rank: sl })),
  ].filter((x) => x.d <= 15).sort((a, b) => b.rank - a.rank || a.d - b.d)
    .filter((x, k, arr) => arr.findIndex((y) => y.qid === x.qid) === k); // a wonder is also a heritage item
  const people = markers.births.filter((b) => b[3] === did).flatMap((b) => b[4]);
  const p = pop.levels.admin2.metrics.population?.[did];
  return `<div class="kind">${kind === 'city' ? '🏙️ Vue de la ville' : '🏘️ Vue de la localité'}</div>${names(fr, ar)}
    <div class="gov">Délégation ${d.name_fr} · gouvernorat ${d.gov_fr} · <span dir="rtl">${d.gov_ar}</span></div>
    <div class="hexinfo">Population de la délégation (RGPH 2024) : <b>${p == null ? 'aucune donnée' : nf(0).format(p)}</b></div>
    <h4>Rendements de la délégation</h4><table class="yields">${yields}</table>
    <h4>Patrimoine à moins de 15 km (${near.length})</h4>
    ${near.length ? `<ul class="people">${near.slice(0, 6).map((x) => `<li>${x.icon} ${wd(x.qid, esc(x.f))} <span class="yrs">${nf(0).format(x.d)} km</span></li>`).join('')}</ul>` : '<p class="note">Aucun site documenté dans Wikidata.</p>'}
    ${people.length ? `<h4>Personnalités nées ici (${people.length})</h4><p class="note">Lieux de naissance (Wikidata) situés dans la délégation ; personnes décédées.</p><ul class="people">${people.slice(0, 5).map(([qid, f, , b, dd]) =>
      `<li>${wd(qid, esc(f))} <span class="yrs">${lifespan(b, dd)}</span></li>`).join('')}</ul>` : ''}
    <div class="src">Sources : ${sourceName('ins_rgph')}, OpenStreetMap (ODbL), Wikidata (CC0) — scores au niveau de la délégation.</div>`;
}
function closeCard() {
  $('#card').classList.add('hidden');
}

// ------------------------------------------------------------------ sources panel
function buildSources() {
  const dlg = $('#sources') as HTMLDialogElement;
  const esc = (s: string | null) => (s ?? '—').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const srcHTML = Object.entries(prov.sources).map(([sid, s]) => `
    <section><h3><a href="${s.url}" target="_blank" rel="noopener">${esc(s.name)}</a> <code>${sid}</code></h3>
    <p><b>Licence :</b> ${esc(s.license)}</p>${s.citation ? `<p><b>Citation :</b> ${esc(s.citation)}</p>` : ''}
    ${s.notes ? `<p class="note">${esc(s.notes)}</p>` : ''}<p class="note">Consulté le ${esc(s.accessed)}</p></section>`).join('');
  const rows = Object.values(index.metrics).flatMap((meta) =>
    Object.entries(meta.levels).map(([lv, x]) => `<tr><td>${meta.label.fr}</td><td>${lv === 'h3' ? 'hexagone' : 'délégation'}</td>
      <td><code>${x!.source_id}</code></td><td>${esc(meta.period)}</td><td>${esc(x!.method)}${x!.estimated ? ' <span class="est">estimé</span>' : ''}${x!.from_level ? ' <span class="est lvl">valeur de niveau supérieur</span>' : ''}</td></tr>`));
  dlg.innerHTML = `<button class="close" aria-label="Fermer">✕</button>
    <h2>📜 Sources & méthodes</h2>
    <p>Aucune valeur n'est inventée : une donnée manquante s'affiche « aucune donnée ». Chaque indicateur indique sa source, sa période et son niveau.
    Découpage : 24 gouvernorats et 264 délégations (OCHA COD-AB 2022). Population : recensement RGPH 2024 (total ${nf(0).format(index.census_total_2024)}).</p>
    ${srcHTML}
    <h2>Indicateurs</h2>
    <table class="metrics"><thead><tr><th>Indicateur</th><th>Niveau</th><th>Source</th><th>Période</th><th>Méthode</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <p class="note">Généré le ${esc(prov.generated)}</p>`;
  dlg.querySelector('.close')!.addEventListener('click', () => dlg.close());
  $('#sources-btn').addEventListener('click', () => dlg.showModal());
}

// keep the legend below the top bar, whose height depends on how many lens buttons wrap
const placeBelowBar = () =>
  document.documentElement.style.setProperty('--below-bar', `${$('#topbar').getBoundingClientRect().bottom + 10}px`);
addEventListener('resize', placeBelowBar);

init().then(placeBelowBar).catch((err) => {
  console.error(err);
  $('#legend').innerHTML = `<p class="error">Erreur de chargement des données : ${err.message}</p>`;
});
