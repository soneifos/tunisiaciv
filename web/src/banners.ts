// City banners at the 24 governorate seats: governorate population (RGPH 2024, sum of its delegations)
// and, close up, the governorate's five yields. A governorate yield is the mean of its delegations'
// lens scores weighted by their 2024 population (documented in docs/CIV_MAPPING.md). The banner shows a
// specialty icon only when the governorate ranks in the top quarter (6 of 24) for that yield.
import type { LensData } from './data';

export const BANNER_YIELDS = ['food', 'production', 'gold', 'science', 'culture'];
export const TOP_QUARTER = 6;

export type GovStats = {
  gov: string;
  pop: number | null;
  scores: Record<string, number | null>; // lens -> 0–10
  ranks: Record<string, number | null>; // lens -> 1..n (1 = highest)
  special: string | null; // lens id of the specialty, if any
};

export function govStats(govOf: Record<string, string>, pop: LensData, lenses: LensData[], govIds: string[]): GovStats[] {
  const popOf = pop.levels.admin2.metrics.population ?? {};
  const out: GovStats[] = govIds.map((gov) => {
    const dids = Object.keys(govOf).filter((d) => govOf[d] === gov);
    const p = dids.map((d) => popOf[d]);
    const scores: Record<string, number | null> = {};
    for (const l of lenses) {
      let sw = 0, s = 0;
      dids.forEach((d, k) => {
        const v = l.levels.admin2.score?.[d], w = p[k];
        if (v != null && w != null) { s += v * w; sw += w; }
      });
      scores[l.id] = sw ? s / sw : null;
    }
    return { gov, pop: p.some((x) => x == null) ? null : p.reduce((a, b) => a! + b!, 0), scores, ranks: {}, special: null };
  });
  for (const l of lenses) {
    const vals = out.map((g) => g.scores[l.id]).filter((v): v is number => v != null);
    for (const g of out) {
      const v = g.scores[l.id];
      g.ranks[l.id] = v == null ? null : 1 + vals.filter((x) => x > v).length;
    }
  }
  for (const g of out) {
    let best: string | null = null;
    for (const id of BANNER_YIELDS) {
      const r = g.ranks[id];
      // best rank; on a tie, the higher score
      if (r != null && r <= TOP_QUARTER && (best == null || r < g.ranks[best]!
        || (r === g.ranks[best] && g.scores[id]! > g.scores[best]!))) best = id;
    }
    g.special = best;
  }
  return out;
}

const SERIF = 'Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif';
const ARABIC = '"Geeza Pro", "Noto Naskh Arabic", serif';
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

export type BannerSpec = {
  name: string;
  arabic: boolean;
  pop: string;
  color: string; // pill colour (specialty lens) or neutral
  icon: string | null; // specialty emoji
  yields: [string, string][] | null; // [emoji, value] for the expanded banner
};

/** banner image: [pop pill][NAME][icon], plus a row of yields when expanded (pixelRatio 2) */
export function bannerImage(b: BannerSpec): ImageData {
  const r = 2, h = 22, pad = 7;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const fPop = `bold 11px ${SERIF}`;
  const fName = b.arabic ? `bold 14px ${ARABIC}` : `bold 13px ${SERIF}`;
  const fIcon = `12px ${EMOJI}`;
  const fY = `11px ${SERIF}`;
  ctx.font = fPop;
  const wPop = ctx.measureText(b.pop).width + 2 * pad;
  ctx.font = fName;
  if (!b.arabic) ctx.fontVariantCaps = 'small-caps';
  const wName = ctx.measureText(b.name).width + 2 * pad;
  ctx.fontVariantCaps = 'normal';
  const wIcon = b.icon ? 20 : 0;
  let wYields = 0;
  if (b.yields) {
    for (const [e, v] of b.yields) {
      ctx.font = fIcon; wYields += ctx.measureText(e).width + 2;
      ctx.font = fY; wYields += ctx.measureText(v).width + 8;
    }
    wYields += 2 * pad;
  }
  const w = Math.ceil(Math.max(wPop + wName + wIcon, wYields));
  const H = b.yields ? h + 17 : h;
  c.width = (w + 2) * r;
  c.height = (H + 3) * r;
  ctx.scale(r, r);
  ctx.translate(1, 1);
  // shadow + body
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath(); ctx.roundRect(1, 2, w, H, 5); ctx.fill();
  ctx.fillStyle = 'rgba(16, 25, 35, 0.96)';
  ctx.beginPath(); ctx.roundRect(0, 0, w, H, 5); ctx.fill();
  // population pill (on the left, also in Arabic: numbers read the same way)
  ctx.fillStyle = b.color;
  ctx.beginPath(); ctx.roundRect(0, 0, wPop, h, [5, 0, 0, b.yields ? 0 : 5]); ctx.fill();
  ctx.strokeStyle = '#c9a45c';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.roundRect(0, 0, w, H, 5); ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff8e6';
  ctx.font = fPop;
  ctx.fillText(b.pop, pad, h / 2 + 1);
  ctx.fillStyle = '#efe4c6';
  ctx.font = fName;
  if (!b.arabic) ctx.fontVariantCaps = 'small-caps';
  ctx.fillText(b.name, wPop + pad, h / 2 + 1);
  ctx.fontVariantCaps = 'normal';
  if (b.icon) {
    ctx.fillStyle = '#2b3d52';
    ctx.beginPath(); ctx.arc(w - 11, h / 2, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c9a45c'; ctx.lineWidth = 1; ctx.stroke();
    ctx.font = fIcon;
    ctx.textAlign = 'center';
    ctx.fillText(b.icon, w - 11, h / 2 + 1);
    ctx.textAlign = 'start';
  }
  if (b.yields) {
    ctx.strokeStyle = 'rgba(201, 164, 92, 0.45)';
    ctx.beginPath(); ctx.moveTo(4, h); ctx.lineTo(w - 4, h); ctx.stroke();
    let x = pad;
    for (const [e, v] of b.yields) {
      ctx.font = fIcon; ctx.fillText(e, x, h + 9); x += ctx.measureText(e).width + 2;
      ctx.font = fY; ctx.fillStyle = '#d9cba5'; ctx.fillText(v, x, h + 9.5); x += ctx.measureText(v).width + 8;
    }
  }
  return ctx.getImageData(0, 0, c.width, c.height);
}
