import { Map as MLMap, setWorkerUrl, type ExpressionSpecification, type MapGeoJSONFeature } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { cellToBoundary, cellToLatLng } from 'h3-js';
import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Polygon, Point } from 'geojson';
import { FOG, INK, NO_DATA, TERRAIN_STYLE, rampFor } from './colors';
import {
  getJSON, getLens, type Hexes, type Index, type LensData, type Level, type Provenance, type Values,
} from './data';
import './style.css';

setWorkerUrl(workerUrl);

type DelegProps = { id: string; gov: string; name_fr: string; name_ar: string; gov_fr: string; gov_ar: string };

const state = { level: 'h3' as Level, active: 'terrain', metric: 'terrain' };
const SRC: Record<Level, string> = { h3: 'hex', admin2: 'deleg' };
const FILL: Record<Level, string> = { h3: 'hex-fill', admin2: 'deleg-fill' };
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const nf = (d: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d });

let index: Index;
let prov: Provenance;
let deleg: Record<string, DelegProps> = {};
let hexDeleg: Record<string, string> = {};
let hexTerrain: Record<string, string | null> = {};
let ids: Record<Level, string[]> = { h3: [], admin2: [] };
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

// ------------------------------------------------------------------ map setup
const map = new MLMap({
  container: 'map',
  style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': FOG } }] },
  bounds: [[7.4, 30.1], [11.7, 37.6]],
  fitBoundsOptions: { padding: { top: 90, bottom: 30, left: 30, right: 340 } },
  attributionControl: { compact: true, customAttribution: 'Données : voir 📜 Sources' },
  dragRotate: false,
});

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

async function init() {
  const [idx, hexes, topo, pv] = await Promise.all([
    getJSON<Index>('index.json'),
    getJSON<Hexes>('geo/hexes.json'),
    getJSON<Topology<{ delegations: GeometryCollection<DelegProps> }>>('geo/delegations.topo.json'),
    getJSON<Provenance>('provenance.json'),
  ]);
  index = idx;
  prov = pv;
  const obj = topo.objects.delegations;
  const delegFC = feature(topo, obj) as unknown as FeatureCollection<Polygon, DelegProps>;
  delegFC.features.forEach((f) => (deleg[f.properties.id] = f.properties));
  ids.admin2 = delegFC.features.map((f) => f.properties.id);

  const hexFC: FeatureCollection<Polygon> = { type: 'FeatureCollection', features: [] };
  const hexPts: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
  for (const [h, di, t] of hexes.cells) {
    hexDeleg[h] = hexes.delegations[di];
    hexTerrain[h] = t;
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
  const data = await getLens(state.active);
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
  map.setLayoutProperty('glyphs', 'visibility', state.level === 'h3' && classMode ? 'visible' : 'none');

  let breaks: number[] = [];
  if (classMode) {
    const m: unknown[] = ['match', ['get', 't']];
    for (const [t, s] of Object.entries(TERRAIN_STYLE)) m.push(t, s.color);
    m.push(NO_DATA);
    map.setPaintProperty('hex-fill', 'fill-color', m as ExpressionSpecification);
  } else {
    const present = Object.values(values!).filter((v): v is number => v !== null);
    const norm = state.metric === 'score' ? (v: number) => v / 10 : percentileNormalizer(present);
    if (state.metric !== 'score') breaks = quantiles(present);
    for (const id of ids[state.level]) {
      const v = values![id];
      map.setFeatureState({ source: src, id }, { v: v === null || v === undefined ? null : norm(v) });
    }
    const interp: unknown[] = ['interpolate', ['linear'], ['feature-state', 'v']];
    ramp.forEach((c, i) => interp.push(i / (ramp.length - 1), c));
    map.setPaintProperty(FILL[state.level], 'fill-color',
      ['case', ['==', ['typeof', ['feature-state', 'v']], 'number'], interp, NO_DATA] as unknown as ExpressionSpecification);
  }
  renderLegend(ramp, breaks);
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
      b.title = `Bientôt — données à venir : ${it.missing.map(planned).join(', ')}`;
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

function renderLegend(ramp: string[], breaks: number[]) {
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
      <p class="note">${state.metric === 'score'
        ? 'Score 0–10 = rang centile moyen pondéré parmi les unités tunisiennes (10 = le plus élevé).'
        : 'Couleurs par quantiles (min, Q1, médiane, Q3, max) : les valeurs extrêmes n’écrasent pas la carte.'}</p>`;
  }
  let lensInfo = '';
  if (isLens(state.active)) {
    const l = index.lenses.find((x) => x.id === state.active)!;
    const wsum = l.available.reduce((a, m) => a + l.weights[m], 0);
    lensInfo = `<p class="note">Indicateurs (poids effectif) : ${l.available.map((m) => `${label(m)} (${Math.round((l.weights[m] / wsum) * 100)} %)`).join(', ')}${
      l.missing.length ? `<br><b>Pas encore de données</b> (exclu du score) : ${l.missing.map(planned).join(', ')}` : ''}</p>`;
  }
  const src = sourcesLine(state.metric === 'score' ? (index.lenses.find((x) => x.id === state.active)?.available ?? []) : [state.metric]);
  el.innerHTML = `<h2>${def.icon} ${def.label.fr} <span class="ar" dir="rtl">${def.label.ar}</span></h2>
    ${select}${body}${lensInfo}
    <div class="nodata"><i style="background:${NO_DATA}"></i> aucune donnée</div>
    <p class="src">${src}</p>
    <p class="lvl">${state.level === 'h3' ? 'Hexagones H3 (~36 km²)' : '264 délégations (COD-AB 2022)'}</p>`;
  $('#metric')?.addEventListener('change', (e) => {
    state.metric = (e.target as HTMLSelectElement).value;
    render();
  });
}
function sourcesLine(metrics: string[]): string {
  const parts = new Set<string>();
  for (const m of metrics) {
    if (m === 'terrain') { parts.add('Copernicus DEM, ESA WorldCover, CHIRPS'); continue; }
    const meta = index.metrics[m]?.levels[state.level];
    if (meta) parts.add(`${sourceName(meta.source_id)} (${index.metrics[m].period})${meta.estimated ? ' — estimé' : ''}`);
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
  if (isLens(state.active)) {
    const s = data.score?.[id];
    h += `<div class="score">${defOf(state.active).icon} ${defOf(state.active).label.fr} : <b>${s == null ? 'aucune donnée' : `${nf(1).format(s)} / 10`}</b></div>`;
  }
  const rows = Object.entries(data.metrics).map(([m, vals]) => {
    const est = index.metrics[m]?.levels[lvl]?.estimated ? ' <span class="est">estimé</span>' : '';
    const on = m === state.metric ? ' class="on"' : '';
    return `<tr${on}><td>${label(m)}</td><td>${fmt(m, vals[id])}${est}</td></tr>`;
  });
  if (rows.length) h += `<table>${rows.join('')}</table>`;
  h += `<div class="src">${sourcesLine(Object.keys(data.metrics))}</div>`;
  return h;
}
function bindHover() {
  const tip = $('#tooltip');
  for (const lv of ['h3', 'admin2'] as Level[]) {
    map.on('mousemove', FILL[lv], (e) => {
      const f = e.features?.[0] as MapGeoJSONFeature | undefined;
      if (!f || state.level !== lv) return;
      const id = String(f.id);
      if (hovered !== id) {
        if (hovered) map.removeFeatureState({ source: SRC[lv], id: hovered }, 'hover');
        hovered = id;
        map.setFeatureState({ source: SRC[lv], id }, { hover: true });
        tip.innerHTML = unitHTML(id);
      }
      tip.classList.remove('hidden');
      const pad = 16, r = tip.getBoundingClientRect();
      const x = e.originalEvent.clientX + pad + r.width > innerWidth ? e.originalEvent.clientX - r.width - pad : e.originalEvent.clientX + pad;
      const y = Math.min(e.originalEvent.clientY + pad, innerHeight - r.height - 8);
      tip.style.transform = `translate(${x}px, ${y}px)`;
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', FILL[lv], () => {
      clearHover();
      map.getCanvas().style.cursor = '';
    });
    map.on('click', FILL[lv], (e) => {
      const f = e.features?.[0];
      if (!f || state.level !== lv) return;
      const card = $('#card');
      card.innerHTML = `<button class="close" aria-label="Fermer">✕</button>${unitHTML(String(f.id))}`;
      card.classList.remove('hidden');
      card.querySelector('.close')!.addEventListener('click', closeCard);
    });
  }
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
      <td><code>${x!.source_id}</code></td><td>${esc(meta.period)}</td><td>${esc(x!.method)}${x!.estimated ? ' <span class="est">estimé</span>' : ''}</td></tr>`));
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
