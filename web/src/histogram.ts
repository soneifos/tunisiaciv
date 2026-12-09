// Legend histogram: how the values on screen are spread, drawn in the lens colours. Hovering a bar
// shows only that range on the map; dragging keeps a range; a click on the active range clears it.
// Scores use their 0–10 scale; raw metrics a linear axis, or a logarithmic one when very skewed
// (max > 20 × median, the explorer's rule).

export type HistOpts = {
  values: number[];
  score: boolean;
  colorAt: (v: number) => string;
  fmt: (v: number) => string;
  count: (n: number) => string; // "12 hexagones"
  text: { hint: string; all: string; log: string };
  onFilter: (inRange: ((v: number) => boolean) | null) => void; // null: show everything
};

const W = 280, H = 44, STRIP = 8, BINS = 36;

export function drawHistogram(box: HTMLElement, o: HistOpts) {
  const vals = o.values;
  if (!vals.length) { box.innerHTML = ''; return; }
  const s = [...vals].sort((a, b) => a - b);
  let min = o.score ? 0 : s[0], max = o.score ? 10 : s[s.length - 1];
  if (min === max) { min -= 0.5; max += 0.5; }
  const med = s[Math.floor(s.length / 2)];
  const log = !o.score && s[0] >= 0 && med > 0 && max / med > 20;
  const c = s[0] > 0 ? 0 : 1;
  const f = (v: number) => (log ? Math.log10(v + c) : v);
  const inv = (x: number) => (log ? 10 ** x - c : x);
  const lo = f(min), hi = f(max);
  const binOf = (v: number) => Math.min(BINS - 1, Math.max(0, Math.floor(((f(v) - lo) / (hi - lo)) * BINS)));
  const counts = new Array(BINS).fill(0);
  for (const v of vals) counts[binOf(v)]++;
  const top = Math.max(...counts);
  const edge = (i: number) => inv(lo + ((hi - lo) * i) / BINS); // raw value at bin boundary i
  const bw = W / BINS;
  const bars = counts.map((n, i) => {
    const color = o.colorAt(inv(lo + ((hi - lo) * (i + 0.5)) / BINS));
    const h = n ? Math.max(1.5, (n / top) * H) : 0;
    return `<rect class="b" data-i="${i}" x="${i * bw + 0.5}" y="${H - h}" width="${bw - 1}" height="${h}" fill="${color}"/>
      <rect x="${i * bw}" y="${H + 2}" width="${bw + 0.3}" height="${STRIP}" fill="${color}"/>`;
  }).join('');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((q) => o.fmt(inv(lo + (hi - lo) * q)));
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H + STRIP + 2}" preserveAspectRatio="none" role="img">
      <rect class="sel" x="0" y="0" width="0" height="${H + STRIP + 2}"/>${bars}
      <rect class="hit" x="0" y="0" width="${W}" height="${H + STRIP + 2}" fill="transparent"/></svg>
    <div class="ticks">${ticks.map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="h-info">${o.text.hint}${log ? ` ${o.text.log}` : ''}</div>`;
  const svg = box.querySelector('svg')!;
  const sel = svg.querySelector<SVGRectElement>('rect.sel')!;
  const info = box.querySelector<HTMLElement>('.h-info')!;
  const hint = info.innerHTML;

  let kept: [number, number] | null = null; // committed range, in bins (inclusive)
  let shown: string | null = null;
  const show = (r: [number, number] | null) => {
    const key = r ? r.join('-') : '';
    if (key === shown) return;
    shown = key;
    svg.classList.toggle('filtering', !!r);
    svg.querySelectorAll<SVGRectElement>('rect.b').forEach((b) => {
      const i = Number(b.dataset.i);
      b.classList.toggle('out', !!r && (i < r[0] || i > r[1]));
    });
    if (!r) {
      sel.setAttribute('width', '0');
      info.innerHTML = hint;
      o.onFilter(null);
      return;
    }
    sel.setAttribute('x', String(r[0] * bw));
    sel.setAttribute('width', String((r[1] - r[0] + 1) * bw));
    const a = edge(r[0]), b = edge(r[1] + 1);
    const n = counts.slice(r[0], r[1] + 1).reduce((x, y) => x + y, 0);
    info.innerHTML = `<b>${o.fmt(a)} – ${o.fmt(b)}</b> : ${o.count(n)}${kept ? ` · <button type="button" class="h-all">${o.text.all}</button>` : ''}`;
    info.querySelector('.h-all')?.addEventListener('click', () => { kept = null; show(null); });
    o.onFilter((v) => { const i = binOf(v); return i >= r[0] && i <= r[1]; });
  };
  const binAt = (ev: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    return Math.min(BINS - 1, Math.max(0, Math.floor(((ev.clientX - r.left) / r.width) * BINS)));
  };
  let anchor: number | null = null;
  svg.addEventListener('pointerdown', (ev) => {
    anchor = binAt(ev);
    svg.setPointerCapture(ev.pointerId);
  });
  svg.addEventListener('pointermove', (ev) => {
    const i = binAt(ev);
    if (anchor !== null) show([Math.min(anchor, i), Math.max(anchor, i)]);
    else if (!kept && ev.pointerType === 'mouse') show([i, i]);
  });
  svg.addEventListener('pointerup', (ev) => {
    if (anchor === null) return;
    const i = binAt(ev);
    const r: [number, number] = [Math.min(anchor, i), Math.max(anchor, i)];
    anchor = null;
    // a click inside the kept range clears it; otherwise the range (or the bar) is kept
    if (kept && r[0] === r[1] && r[0] >= kept[0] && r[0] <= kept[1]) { kept = null; show(null); return; }
    kept = r;
    shown = null;
    show(r);
  });
  svg.addEventListener('pointerleave', () => { if (anchor === null) show(kept); });
}
