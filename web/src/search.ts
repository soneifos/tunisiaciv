// Search box: governorates, delegations and towns, by French or Arabic name (accents, hamza forms
// and short vowels ignored). "/" or Ctrl/⌘+K focuses it (main.ts).
export type Entry = { kind: 'gov' | 'deleg' | 'place'; id: string; fr: string; ar: string; sub: string; kindText: string };

export const normalize = (s: string) => s.toLowerCase().normalize('NFD')
  .replace(/[̀-ͯ]/g, '') // Latin accents
  .replace(/[ً-ٰٟـ]/g, '') // Arabic short vowels, tatweel
  .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

const KIND_ORDER = { gov: 0, deleg: 1, place: 2 };

export function find(entries: (Entry & { keys?: string[] })[], query: string, max = 8): Entry[] {
  const q = normalize(query);
  if (!q) return [];
  const scored: [number, Entry][] = [];
  for (const e of entries) {
    const keys = (e.keys ??= [normalize(e.fr), normalize(e.ar)]);
    let best = 9;
    for (const k of keys) {
      if (k.startsWith(q)) best = Math.min(best, 0);
      else if (k.split(' ').some((w) => w.startsWith(q))) best = Math.min(best, 1);
      else if (k.includes(q)) best = Math.min(best, 2);
    }
    if (best < 9) scored.push([best * 10 + KIND_ORDER[e.kind], e]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].fr.length - b[1].fr.length).slice(0, max).map(([, e]) => e);
}

export function setupSearch(box: HTMLElement, entries: Entry[], placeholder: string, empty: string,
  nameOf: (e: Entry) => string, onPick: (e: Entry) => void) {
  box.innerHTML = `<button type="button" class="s-btn" aria-label="${placeholder}">🔍</button>
    <input type="search" placeholder="${placeholder}" aria-label="${placeholder}" autocomplete="off" spellcheck="false">
    <kbd>/</kbd><ul class="panel hidden" role="listbox"></ul>`;
  const input = box.querySelector('input')!;
  const list = box.querySelector('ul')!;
  let hits: Entry[] = [];
  let sel = 0;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const show = () => {
    hits = find(entries, input.value);
    sel = 0;
    if (!input.value.trim()) { list.classList.add('hidden'); return; }
    list.innerHTML = hits.length
      ? hits.map((e, i) => `<li role="option" data-i="${i}" class="${i === sel ? 'on' : ''}"><b>${esc(nameOf(e))}</b>
          <small>${esc(e.kindText)}${e.sub ? ` · ${esc(e.sub)}` : ''}</small></li>`).join('')
      : `<li class="none">${empty}</li>`;
    list.classList.remove('hidden');
  };
  const mark = () => list.querySelectorAll('li').forEach((li, i) => li.classList.toggle('on', i === sel));
  const pick = (i: number) => {
    const e = hits[i];
    if (!e) return;
    close();
    onPick(e);
  };
  const close = () => {
    list.classList.add('hidden');
    input.value = '';
    input.blur();
    box.classList.remove('open');
  };
  input.addEventListener('input', show);
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { sel = Math.min(sel + 1, hits.length - 1); mark(); ev.preventDefault(); }
    else if (ev.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); mark(); ev.preventDefault(); }
    else if (ev.key === 'Enter') pick(sel);
    else if (ev.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) list.classList.add('hidden'); }, 150));
  list.addEventListener('mousedown', (ev) => {
    const li = (ev.target as HTMLElement).closest('li[data-i]') as HTMLElement | null;
    if (li) { ev.preventDefault(); pick(Number(li.dataset.i)); }
  });
  // phones: the magnifier button opens the field on its own row
  box.querySelector('.s-btn')!.addEventListener('click', () => {
    box.classList.toggle('open');
    if (box.classList.contains('open')) input.focus();
  });
  return { focus: () => { box.classList.add('open'); input.focus(); input.select(); } };
}
