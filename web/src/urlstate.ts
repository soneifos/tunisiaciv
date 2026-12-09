// What is on screen, kept in the address bar (#l=food&m=score&lv=h3&u=…&v=lon,lat,zoom) so a link
// reopens the same view. The language stays in ?lang= (i18n.ts).
export type UrlState = { l?: string; m?: string; lv?: string; u?: string; v?: [number, number, number] };

export function readUrl(): UrlState {
  const p = new URLSearchParams(location.hash.slice(1));
  const v = p.get('v')?.split(',').map(Number);
  return {
    l: p.get('l') ?? undefined,
    m: p.get('m') ?? undefined,
    lv: p.get('lv') ?? undefined,
    u: p.get('u') ?? undefined,
    v: v && v.length === 3 && v.every(Number.isFinite) ? (v as [number, number, number]) : undefined,
  };
}

export function writeUrl(s: UrlState) {
  const parts = Object.entries({ ...s, v: s.v?.join(',') })
    .filter(([, x]) => x != null && x !== '')
    .map(([k, x]) => `${k}=${encodeURIComponent(String(x)).replace(/%2C/g, ',')}`);
  history.replaceState(null, '', `${location.pathname}${location.search}#${parts.join('&')}`);
}
