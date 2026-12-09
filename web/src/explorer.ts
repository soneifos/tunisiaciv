// Explorer panel: any two delegation-level columns (indicator or lens score) -> scatter plot + sortable table,
// linked to the map (hover = highlight, click = card). Data: explorer.json (pipeline/build/web.py).
import { getJSON, type Index } from './data';
import { L, lang, locale, t } from './i18n';

export interface ExplorerData {
  units: string[];
  metrics: Record<string, (number | null)[]>;
  scores: Record<string, (number | null)[]>;
}
type Deleg = { id: string; gov: string; name_fr: string; name_ar: string; gov_fr: string; gov_ar: string };
export interface ExplorerCtx {
  index: Index;
  deleg: Record<string, Deleg>;
  fmt: (metric: string, v: number | null, withUnit?: boolean) => string;
  label: (metric: string) => string;
  unitOf: (metric: string) => string;
  sourcesLine: (metrics: string[]) => string;
  onHover: (did: string | null) => void;
  onSelect: (did: string) => void;
  onBack?: () => void; // opened from the council: a link back to it
}

const W = 560, H = 250, M = { l: 58, r: 14, t: 10, b: 44 };
const DOT = '#7fb6dd', RING = '#ecd08e';
const SCORE = 'score:';
const nf = (d: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: d });
const nm = (fr: string, ar: string) => (lang === 'ar' && ar ? ar : fr);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

let ctx: ExplorerCtx;
let data: ExplorerData | null = null;
const st = { x: '', y: '', gov: '', sort: 'x' as 'name' | 'gov' | 'x' | 'y', desc: true, hot: null as string | null };

const el = () => document.querySelector('#explorer') as HTMLElement;
export const explorerOpen = () => !el().classList.contains('hidden');

// ---------------------------------------------------------------- columns
function column(key: string): (number | null)[] {
  return key.startsWith(SCORE) ? data!.scores[key.slice(SCORE.length)] ?? [] : data!.metrics[key] ?? [];
}
function colLabel(key: string): string {
  if (!key.startsWith(SCORE)) return ctx.label(key);
  const lens = ctx.index.lenses.find((l) => l.id === key.slice(SCORE.length));
  return t('score_of', { l: lens ? L(lens.label) : key });
}
function colFmt(key: string, v: number | null, withUnit = true): string {
  if (v == null) return t('no_data');
  return key.startsWith(SCORE) ? (withUnit ? `\u2066${nf(1).format(v)} / 10\u2069` : nf(1).format(v)) : ctx.fmt(key, v, withUnit);
}
const colMetrics = (key: string) =>
  key.startsWith(SCORE) ? ctx.index.lenses.find((l) => l.id === key.slice(SCORE.length))?.available ?? [] : [key];
const levelMeta = (key: string) => (key.startsWith(SCORE) ? undefined : ctx.index.metrics[key]?.levels.admin2);
// log axis (log10(1 + v)) for strongly skewed indicators (densities, counts): no negative value and a
// maximum more than 20 times the median; the axis title says so
function isLog(key: string): boolean {
  if (key.startsWith(SCORE)) return false;
  const v = column(key).filter((x): x is number => x != null).sort((a, b) => a - b);
  if (!v.length || v[0] < 0) return false;
  const med = v[Math.floor(v.length / 2)];
  return med > 0 ? v[v.length - 1] / med > 20 : v[v.length - 1] > 0;
}

// ---------------------------------------------------------------- stats
function ranks(v: number[]): number[] {
  const idx = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(v.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2; // average rank of ties
    i = j + 1;
  }
  return r;
}
function spearman(x: number[], y: number[]): number | null {
  const rx = ranks(x), ry = ranks(y), n = x.length;
  const mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (rx[i] - mx) * (ry[i] - my);
    sxx += (rx[i] - mx) ** 2;
    syy += (ry[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

// ---------------------------------------------------------------- axes
type Axis = { tf: (v: number) => number; px: (v: number) => number; ticks: number[]; log: boolean };
function niceTicks(lo: number, hi: number, n = 5): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
  return out;
}
function axis(key: string, vals: number[], range: [number, number]): Axis {
  const log = isLog(key);
  const tf = log ? (v: number) => Math.log10(1 + v) : (v: number) => v;
  let lo = Math.min(...vals.map(tf)), hi = Math.max(...vals.map(tf));
  if (key.startsWith(SCORE)) { lo = 0; hi = 10; }
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.04;
  const [a, b] = [lo - pad, hi + pad];
  const px = (v: number) => range[0] + ((tf(v) - a) / (b - a)) * (range[1] - range[0]);
  let ticks: number[];
  if (log) {
    ticks = [0, ...Array.from({ length: 9 }, (_, p) => 10 ** p)].filter((v) => tf(v) >= a && tf(v) <= b);
  } else {
    ticks = niceTicks(lo, hi).filter((v) => v >= a && v <= b);
  }
  return { tf, px, ticks, log };
}

// ---------------------------------------------------------------- render
function options(sel: string): string {
  const scores = Object.keys(data!.scores).map((id) => SCORE + id);
  const metrics = Object.keys(data!.metrics).sort((a, b) => colLabel(a).localeCompare(colLabel(b), locale));
  const opt = (k: string) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(colLabel(k))}</option>`;
  return `<optgroup label="${t('og_scores')}">${scores.map(opt).join('')}</optgroup>
    <optgroup label="${t('og_metrics')}">${metrics.map(opt).join('')}</optgroup>`;
}
// table header: label + unit, so the cells carry bare numbers
function headLabel(key: string): string {
  const u = key.startsWith(SCORE) ? '/10' : ctx.unitOf(key);
  return `${colLabel(key)}${u ? ` (${u})` : ''}`;
}
function axisTitle(key: string, log: boolean): string {
  const u = key.startsWith(SCORE) ? '0–10' : ctx.unitOf(key);
  const meta = levelMeta(key);
  return `${colLabel(key)}${u ? ` (${u})` : ''}${log ? ` · ${t('log_axis')}` : ''}${meta?.estimated ? ` · ${t('estimated')}` : ''}`;
}

function render() {
  const root = el();
  const govs = [...new Map(Object.values(ctx.deleg).map((d) => [d.gov, nm(d.gov_fr, d.gov_ar)])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], locale));
  root.innerHTML = `<button class="close" aria-label="${t('close')}">✕</button>
    ${ctx.onBack ? `<button type="button" class="back">${t('council_back')}</button>` : ''}<h2>${t('explorer_h')}</h2>
    <div class="ex-controls">
      <label>${t('axis_x')}<select id="ex-x">${options(st.x)}</select></label>
      <label>${t('axis_y')}<select id="ex-y">${options(st.y)}</select></label>
      <label class="wide">${t('th_gov')}<select id="ex-gov"><option value="">${t('all_govs')}</option>
        ${govs.map(([g, n]) => `<option value="${g}" ${g === st.gov ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
    </div>
    <div class="ex-chart"></div>
    <div class="ex-notes"></div>
    <div class="ex-table"></div>`;
  root.querySelector('.close')!.addEventListener('click', closeExplorer);
  root.querySelector('.back')?.addEventListener('click', () => ctx.onBack?.());
  const bind = (id: string, k: 'x' | 'y' | 'gov') => root.querySelector(`#${id}`)!.addEventListener('change', (e) => {
    st[k] = (e.target as HTMLSelectElement).value;
    draw();
  });
  bind('ex-x', 'x');
  bind('ex-y', 'y');
  bind('ex-gov', 'gov');
  draw();
}

function draw() {
  const root = el();
  const xs = column(st.x), ys = column(st.y);
  const units = data!.units;
  const both = units.map((_, i) => i).filter((i) => xs[i] != null && ys[i] != null);
  const inGov = (i: number) => !st.gov || ctx.deleg[units[i]]?.gov === st.gov;

  // scatter
  const chart = root.querySelector('.ex-chart') as HTMLElement;
  if (both.length < 3) {
    chart.innerHTML = `<p class="note">${t('too_few')}</p>`;
  } else {
    const ax = axis(st.x, both.map((i) => xs[i]!), [M.l, W - M.r]);
    const ay = axis(st.y, both.map((i) => ys[i]!), [H - M.b, M.t]);
    const grid = [
      ...ax.ticks.map((v) => `<line x1="${ax.px(v)}" x2="${ax.px(v)}" y1="${M.t}" y2="${H - M.b}"/>
        <text x="${ax.px(v)}" y="${H - M.b + 14}" text-anchor="middle">${colFmt(st.x, v, false)}</text>`),
      ...ay.ticks.map((v) => `<line x1="${M.l}" x2="${W - M.r}" y1="${ay.px(v)}" y2="${ay.px(v)}"/>
        <text x="${M.l - 6}" y="${ay.px(v) + 4}" text-anchor="end">${colFmt(st.y, v, false)}</text>`),
    ].join('');
    // dimmed points first, so the governorate's points are drawn on top
    const order = [...both].sort((a, b) => Number(inGov(a)) - Number(inGov(b)));
    const dots = order.map((i) => `<circle data-i="${i}" cx="${ax.px(xs[i]!).toFixed(1)}" cy="${ay.px(ys[i]!).toFixed(1)}" r="4"
      class="${inGov(i) ? '' : 'dim'}"/>`).join('');
    chart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" dir="ltr" role="img" aria-label="${esc(`${colLabel(st.x)} × ${colLabel(st.y)}`)}">
      <g class="grid">${grid}</g>
      <text class="title" x="${(M.l + W - M.r) / 2}" y="${H - 6}" text-anchor="middle">${esc(axisTitle(st.x, ax.log))}</text>
      <text class="title" transform="translate(13 ${(M.t + H - M.b) / 2}) rotate(-90)" text-anchor="middle">${esc(axisTitle(st.y, ay.log))}</text>
      <g class="dots" fill="${DOT}">${dots}</g><g class="hot"></g></svg><div class="ex-tip hidden"></div>`;
    const svg = chart.querySelector('svg')!;
    const pts = order.map((i) => ({ i, x: ax.px(xs[i]!), y: ay.px(ys[i]!) }));
    // nearest point within 14 px of the chart's coordinates (a larger hit target than the 8 px dot)
    const nearest = (e: MouseEvent): string | null => {
      const r = svg.getBoundingClientRect(), k = W / r.width;
      const mx = (e.clientX - r.left) * k, my = (e.clientY - r.top) * k;
      let best: { i: number; d: number } | null = null;
      for (const p of pts) {
        const d = Math.hypot(p.x - mx, p.y - my);
        if (d < 14 && (!best || d < best.d)) best = { i: p.i, d };
      }
      return best ? units[best.i] : null;
    };
    svg.addEventListener('mousemove', (e) => {
      const did = nearest(e);
      hover(did, true);
      svg.style.cursor = did ? 'pointer' : '';
    });
    svg.addEventListener('mouseleave', () => hover(null, true));
    svg.addEventListener('click', (e) => { const did = nearest(e); if (did) ctx.onSelect(did); }); // taps too
  }

  // notes: n, correlation, governorate-level columns, sources
  const notes: string[] = [];
  const parts = [t('n_pairs', { n: both.length, t: units.length })];
  const rho = both.length >= 10 ? spearman(both.map((i) => xs[i]!), both.map((i) => ys[i]!)) : null;
  if (rho != null) parts.push(`<span title="${t('not_causal')}">${t('spearman', { r: nf(2).format(rho) })}</span>`);
  if (st.gov) parts.push(t('others_dimmed'));
  notes.push(`<p class="stats">${parts.join(' · ')}</p>`);
  if (rho != null) notes.push(`<p class="note">${t('not_causal')} ${t('explorer_hint')}</p>`);
  else notes.push(`<p class="note">${t('explorer_hint')}</p>`);
  for (const k of new Set([st.x, st.y]))
    if (levelMeta(k)?.from_level === 'admin1') notes.push(`<p class="caveat">${t('gov_level_note', { m: esc(colLabel(k)) })}</p>`);
  notes.push(`<p class="src">${ctx.sourcesLine([...new Set([...colMetrics(st.x), ...colMetrics(st.y)])])}</p>`);
  (root.querySelector('.ex-notes') as HTMLElement).innerHTML = notes.join('');

  drawTable();
}

function drawTable() {
  const xs = column(st.x), ys = column(st.y);
  const units = data!.units;
  const rows = units.map((id, i) => ({ id, i, d: ctx.deleg[id] })).filter((r) => r.d && (!st.gov || r.d.gov === st.gov));
  const key = (r: (typeof rows)[number]): string | number | null =>
    st.sort === 'name' ? nm(r.d.name_fr, r.d.name_ar) : st.sort === 'gov' ? nm(r.d.gov_fr, r.d.gov_ar) : st.sort === 'x' ? xs[r.i] : ys[r.i];
  rows.sort((a, b) => {
    const ka = key(a), kb = key(b);
    if (ka == null || kb == null) return ka == null ? (kb == null ? 0 : 1) : -1; // nulls last, both directions
    const c = typeof ka === 'string' ? ka.localeCompare(kb as string, locale) : ka - (kb as number);
    return st.desc ? -c : c;
  });
  const th = (k: typeof st.sort, text: string, num = false) =>
    `<th data-k="${k}" class="${num ? 'num' : ''}" aria-sort="${st.sort === k ? (st.desc ? 'descending' : 'ascending') : 'none'}">${esc(text)}${
      st.sort === k ? (st.desc ? ' ▾' : ' ▴') : ''}</th>`;
  const tbl = el().querySelector('.ex-table') as HTMLElement;
  tbl.innerHTML = `<table><thead><tr><th class="num">#</th>${th('name', t('th_deleg'))}${th('gov', t('th_gov'))}${
    th('x', headLabel(st.x), true)}${th('y', headLabel(st.y), true)}</tr></thead><tbody>${rows.map((r, n) =>
    `<tr data-id="${r.id}" class="${r.id === st.hot ? 'hot' : ''}"><td class="num">${n + 1}</td><td>${esc(nm(r.d.name_fr, r.d.name_ar))}</td>
      <td>${esc(nm(r.d.gov_fr, r.d.gov_ar))}</td><td class="num">${colFmt(st.x, xs[r.i], false)}</td><td class="num">${colFmt(st.y, ys[r.i], false)}</td></tr>`).join('')}
    </tbody></table>`;
  tbl.querySelectorAll<HTMLElement>('th[data-k]').forEach((h) => h.addEventListener('click', () => {
    const k = h.dataset.k as typeof st.sort;
    st.desc = st.sort === k ? !st.desc : k === 'x' || k === 'y'; // numbers start high-to-low, names A-Z
    st.sort = k;
    drawTable();
  }));
  const body = tbl.querySelector('tbody')!;
  body.addEventListener('mouseover', (e) => {
    const tr = (e.target as HTMLElement).closest('tr');
    if (tr) hover(tr.dataset.id!, false);
  });
  body.addEventListener('mouseleave', () => hover(null, false));
  body.addEventListener('click', (e) => {
    const tr = (e.target as HTMLElement).closest('tr');
    if (tr) ctx.onSelect(tr.dataset.id!);
  });
}

// ---------------------------------------------------------------- linking
function hover(did: string | null, fromChart: boolean) {
  if (did === st.hot) return;
  ctx.onHover(did);
  highlight(did, fromChart);
}
/** Highlight a delegation in the chart and table (called on hover in the panel and on the map). */
export function highlight(did: string | null, showTip = false, scroll = false) {
  if (!data || !explorerOpen()) return;
  st.hot = did;
  const root = el();
  root.querySelectorAll('.ex-table tr.hot').forEach((r) => r.classList.remove('hot'));
  const hot = root.querySelector('.ex-chart g.hot');
  const tip = root.querySelector('.ex-tip') as HTMLElement | null;
  if (hot) hot.innerHTML = '';
  tip?.classList.add('hidden');
  if (!did) return;
  const row = root.querySelector(`.ex-table tr[data-id="${did}"]`);
  row?.classList.add('hot');
  if (scroll) row?.scrollIntoView({ block: 'nearest' });
  const i = data.units.indexOf(did);
  const dot = root.querySelector(`.ex-chart circle[data-i="${i}"]`);
  if (!dot || !hot) return;
  const [cx, cy] = [dot.getAttribute('cx')!, dot.getAttribute('cy')!];
  hot.innerHTML = `<circle cx="${cx}" cy="${cy}" r="7" fill="${DOT}" stroke="${RING}" stroke-width="2.5"/>`;
  if (!showTip || !tip) return;
  const d = ctx.deleg[did];
  tip.innerHTML = `<b>${esc(nm(d.name_fr, d.name_ar))}</b> · ${esc(nm(d.gov_fr, d.gov_ar))}<br>
    ${esc(colLabel(st.x))} : ${colFmt(st.x, column(st.x)[i])}<br>${esc(colLabel(st.y))} : ${colFmt(st.y, column(st.y)[i])}`;
  tip.classList.remove('hidden');
  const svg = root.querySelector('.ex-chart svg')!.getBoundingClientRect(), k = svg.width / W;
  const left = +cx * k, top = +cy * k;
  tip.style.left = `${Math.min(left + 12, svg.width - tip.offsetWidth - 4)}px`;
  tip.style.top = `${top > svg.height / 2 ? top - tip.offsetHeight - 10 : top + 12}px`;
}

/** Delegation columns (explorer.json), also used by the national leaderboards. */
export const explorerData = async () => (data ??= await getJSON<ExplorerData>('explorer.json'));

/** `y` given (an advisor's two indicators): both axes are set; otherwise the last axes are kept when still valid. */
export async function openExplorer(c: ExplorerCtx, initial: string, y?: string) {
  ctx = c;
  data = await explorerData();
  const valid = (k: string) => (k.startsWith(SCORE) ? k.slice(SCORE.length) in data!.scores : k in data!.metrics);
  if (y && valid(initial) && valid(y)) { st.x = initial; st.y = y; st.sort = 'x'; }
  if (!st.x || !valid(st.x)) st.x = valid(initial) ? initial : `${SCORE}${Object.keys(data.scores)[0]}`;
  if (!st.y || !valid(st.y)) st.y = st.x === 'population_density' ? `${SCORE}amenities` : 'population_density';
  el().classList.remove('hidden');
  document.body.classList.add('exploring');
  render();
}
export function closeExplorer() {
  ctx?.onHover(null);
  st.hot = null;
  el().classList.add('hidden');
  document.body.classList.remove('exploring');
}
