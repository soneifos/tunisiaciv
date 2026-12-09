// Advisors: short texts about one delegation, generated from explorer.json with fixed templates (no language
// model, no number that is not in the data). Each fact = value + where it stands among the 264 delegations
// (or the 24 governorates for a governorate-level value) + its rank inside the governorate.
import { getJSON, type Index } from './data';
import type { ExplorerData } from './explorer';
import { lang, t } from './i18n';

type Better = 'high' | 'low' | null; // null: no "better" direction (temperature…): plain comparison
interface Advisor { id: string; icon: string; facts: [string, Better][] }
export const ADVISORS: Advisor[] = [
  { id: 'water', icon: '💧', facts: [['water_access', 'high'], ['sewage_access', 'high'], ['rainfall_annual', 'high']] },
  { id: 'health', icon: '🏥', facts: [['dist_hospital', 'low'], ['dist_pharmacy', 'low'], ['electricity_access', 'high']] },
  { id: 'edu', icon: '🎓', facts: [['higher_education_share', 'high'], ['bac_pass_rate', 'high'], ['schools_per_1000', null],
    ['internet_fixed_mbps', 'high'], ['internet_mobile_mbps', 'high'], ['illiteracy_rate', 'low']] },
  { id: 'econ', icon: '💰', facts: [['household_wealth_index', 'high'], ['unemployment_rate', 'low'], ['poverty_rate', 'low'],
    ['nightlights_radiance', 'high']] },
  { id: 'culture', icon: '🎭', facts: [['heritage_sites', 'high'], ['protected_monuments', 'high'], ['museums_theatres', 'high'],
    ['hotels', 'high']] },
  { id: 'climate', icon: '🌦️', facts: [['temp_max_warmest_month', null], ['temp_min_coldest_month', null], ['tree_share', 'high'],
    ['cropland_share', null]] },
];
// advisor opened first, after the lens shown on the map
const BY_LENS: Record<string, string> = {
  water: 'water', amenities: 'health', livability: 'health', science: 'edu', internet: 'edu', gold: 'econ',
  production: 'econ', jobs: 'econ', education: 'edu', culture: 'culture', faith: 'culture', climate: 'climate', terrain: 'climate', food: 'climate',
  farming: 'climate', beach: 'climate',
};
export const advisorFor = (lens: string) => BY_LENS[lens] ?? 'water';

type Deleg = { gov: string; gov_fr: string; gov_ar: string };
export interface AdvisorCtx {
  index: Index;
  deleg: Record<string, Deleg>;
  fmt: (metric: string, v: number | null) => string;
  label: (metric: string) => string;
  sources: (metrics: string[]) => string; // delegation-level sources line
}
interface Fact { m: string; better: Better; v: number | null; p: number | null; phrase: string; rank: string }

let data: Promise<ExplorerData> | null = null;
const nm = (fr: string, ar: string) => (lang === 'ar' && ar ? ar : fr);
const tk = (k: string, v?: Record<string, string | number>) => t(k as Parameters<typeof t>[0], v);

/** Share of the other units below `v` (ties count half), in [0, 1]: 1 = highest value. */
function share(v: number, all: number[]): number {
  let below = 0, same = 0;
  for (const x of all) { if (x < v) below++; else if (x === v) same++; }
  return all.length > 1 ? (below + (same - 1) / 2) / (all.length - 1) : 0.5;
}
function phrase(p: number, better: Better, gov: boolean): string {
  const k = gov ? 'g' : 'd'; // "délégations" or "gouvernorats"
  if (!better) return tk(`p_higher_${k}`, { p: Math.round(p * 20) * 5 });
  if (p >= 0.9) return tk(`p_top10_${k}`);
  if (p >= 0.75) return tk(`p_q4_${k}`);
  if (p >= 0.5) return tk(`p_q3_${k}`);
  if (p >= 0.25) return tk(`p_q2_${k}`);
  if (p >= 0.1) return tk(`p_q1_${k}`);
  return tk(`p_bot10_${k}`);
}

function facts(ex: ExplorerData, ctx: AdvisorCtx, did: string, adv: Advisor): Fact[] {
  const i = ex.units.indexOf(did), gov = ctx.deleg[did]?.gov;
  return adv.facts.filter(([m]) => ex.metrics[m]).map(([m, better]) => {
    const col = ex.metrics[m], v = col[i];
    if (v == null) return { m, better, v, p: null, phrase: '', rank: '' };
    const govLevel = ctx.index.metrics[m]?.levels.admin2?.from_level === 'admin1';
    // governorate-level value: compare governorates (one value each), not 264 copies of 24 values
    const pool = govLevel
      ? [...new Map(ex.units.map((u, j) => [ctx.deleg[u]?.gov, col[j]])).values()].filter((x): x is number => x != null)
      : col.filter((x): x is number => x != null);
    const up = share(v, pool);
    const p = better === 'low' ? 1 - up : up; // p: 1 = best placed (or highest value when no direction)
    let rank = '';
    // rank among `list`; ties share a range ("rangs 1–7, ex æquo") instead of all claiming rank 1
    const rankText = (list: number[], one: string, tie: string) => {
      const r = list.filter((x) => (better === 'low' ? x < v : x > v)).length + 1;
      const same = list.filter((x) => x === v).length;
      return same > 1 ? tk(tie, { r, r2: r + same - 1, n: list.length }) : tk(one, { r, n: list.length });
    };
    if (govLevel) {
      rank = rankText(pool, 'rank_govs', 'rank_govs_tie');
    } else {
      const mine = ex.units.map((u, j) => (ctx.deleg[u]?.gov === gov ? col[j] : null)).filter((x): x is number => x != null);
      rank = rankText(mine, 'rank_gov', 'rank_gov_tie');
    }
    return { m, better, v, p, phrase: phrase(p, better, govLevel), rank };
  });
}

function advisorBody(ex: ExplorerData, ctx: AdvisorCtx, did: string, adv: Advisor): string {
  const fs = facts(ex, ctx, did, adv);
  const ranked = fs.filter((f) => f.better && f.p != null).sort((a, b) => b.p! - a.p!);
  const best = ranked[0], worst = ranked[ranked.length - 1];
  const lines: string[] = [];
  if (best && best.p! >= 0.75) lines.push(`✅ ${t('adv_strong', { x: `<b>${ctx.label(best.m)}</b> (${best.phrase})` })}`);
  if (worst && worst !== best && worst.p! <= 0.25) lines.push(`⚠️ ${t('adv_weak', { x: `<b>${ctx.label(worst.m)}</b> (${worst.phrase})` })}`);
  if (!lines.length) lines.push(ranked.length ? t('adv_even') : '');
  const year = (m: string) => {
    const y = ctx.index.metrics[m]?.levels.admin2?.year;
    return y && y < 2020 ? ` <span class="est">${y}</span>` : ''; // old figures say so
  };
  const rows = fs.map((f) => `<li><b>${ctx.label(f.m)}</b> : ${ctx.fmt(f.m, f.v)}${year(f.m)}${
    f.p == null ? '' : ` — ${f.phrase} · <span class="rk">${f.rank}</span>`}</li>`).join('');
  return `<p class="adv-sum">${lines.filter(Boolean).join('<br>')}</p><ul class="adv-facts">${rows}</ul>
    <p class="src">${ctx.sources(fs.map((f) => f.m))}</p>`;
}

/** Fill `box` with the advisor tabs for delegation `did`; `first` = advisor shown first. */
export async function renderAdvisors(box: HTMLElement, ctx: AdvisorCtx, did: string, first: string) {
  data ??= getJSON<ExplorerData>('explorer.json');
  let ex: ExplorerData;
  try { ex = await data; } catch { data = null; box.innerHTML = `<p class="note">${t('adv_unavailable')}</p>`; return; }
  if (!ex.units.includes(did)) { box.innerHTML = ''; return; }
  const d = ctx.deleg[did];
  const show = (id: string) => {
    const adv = ADVISORS.find((a) => a.id === id)!;
    box.querySelectorAll<HTMLButtonElement>('.adv-tabs button').forEach((b) => {
      b.classList.toggle('on', b.dataset.a === id);
      b.setAttribute('aria-selected', String(b.dataset.a === id));
    });
    box.querySelector('.adv-body')!.innerHTML = `<div class="adv-h">${adv.icon} ${tk(`adv_${adv.id}`)}</div>
      ${advisorBody(ex, ctx, did, adv)}`;
  };
  box.innerHTML = `<h4>${t('adv_title')}</h4>
    <div class="adv-tabs" role="tablist">${ADVISORS.map((a) => `<button role="tab" data-a="${a.id}"
      title="${tk(`adv_${a.id}`)}">${a.icon}</button>`).join('')}</div>
    <div class="adv-body" role="tabpanel"></div>
    <p class="note">${t('adv_note', { g: nm(d.gov_fr, d.gov_ar) })}</p>`;
  box.querySelectorAll<HTMLButtonElement>('.adv-tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.a!)));
  show(first);
}
