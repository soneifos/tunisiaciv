// Share: copy the link of the current view (urlstate.ts keeps it in the address bar) or download a
// PNG of the map with a caption (lens, colour scale, sources, attribution).
import type { Map as MLMap } from 'maplibre-gl';

/** the map as drawn on the next frame (the WebGL buffer is only readable right after a render) */
export function grab(map: MLMap): Promise<HTMLCanvasElement> {
  return new Promise((resolve) => {
    map.once('render', () => {
      const gl = map.getCanvas();
      const c = document.createElement('canvas');
      c.width = gl.width;
      c.height = gl.height;
      c.getContext('2d')!.drawImage(gl, 0, 0);
      resolve(c);
    });
    map.triggerRepaint();
  });
}

export type Caption = {
  title: string;
  subtitle: string;
  ramp: string[] | null; // colour scale (null for terrain classes)
  ticks: string[];
  lines: string[]; // sources, attribution, link
  rtl: boolean;
};

const SERIF = '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Geeza Pro", "Noto Naskh Arabic", serif';

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > width && line) { out.push(line); line = w; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export async function mapPNG(map: MLMap, cap: Caption): Promise<Blob> {
  const shot = await grab(map);
  const r = shot.width / map.getCanvas().clientWidth; // device pixel ratio of the map canvas
  const W = shot.width, pad = 16 * r;
  const meas = document.createElement('canvas').getContext('2d')!;
  meas.font = `${11 * r}px ${SERIF}`;
  const lines = cap.lines.flatMap((l) => wrap(meas, l, W - 2 * pad));
  const footH = pad + 24 * r + 18 * r + (cap.ramp ? 30 * r : 0) + lines.length * 15 * r + pad;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = shot.height + footH;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(shot, 0, 0);
  ctx.fillStyle = '#131e2a';
  ctx.fillRect(0, shot.height, W, footH);
  ctx.fillStyle = '#c9a45c';
  ctx.fillRect(0, shot.height, W, 2 * r);
  ctx.direction = cap.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = 'start';
  const x0 = cap.rtl ? W - pad : pad;
  let y = shot.height + pad + 18 * r;
  ctx.fillStyle = '#efe4c6';
  ctx.font = `bold ${18 * r}px ${SERIF}`;
  ctx.fillText(cap.title, x0, y);
  y += 18 * r;
  ctx.fillStyle = '#ecd08e';
  ctx.font = `${13 * r}px ${SERIF}`;
  ctx.fillText(cap.subtitle, x0, y);
  if (cap.ramp) {
    // the colour scale stays left-to-right, like the legend
    y += 10 * r;
    const bw = Math.min(360 * r, W - 2 * pad);
    const bx = cap.rtl ? W - pad - bw : pad;
    const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    cap.ramp.forEach((col, i) => g.addColorStop(i / (cap.ramp!.length - 1), col));
    ctx.fillStyle = g;
    ctx.fillRect(bx, y, bw, 8 * r);
    ctx.font = `${10 * r}px ${SERIF}`;
    ctx.fillStyle = '#efe4c6';
    ctx.direction = 'ltr';
    cap.ticks.forEach((tk, i) => {
      ctx.textAlign = i === 0 ? 'left' : i === cap.ticks.length - 1 ? 'right' : 'center';
      ctx.fillText(tk, bx + (bw * i) / (cap.ticks.length - 1), y + 20 * r);
    });
    ctx.direction = cap.rtl ? 'rtl' : 'ltr';
    ctx.textAlign = 'start';
    y += 20 * r;
  }
  ctx.font = `${11 * r}px ${SERIF}`;
  ctx.fillStyle = '#b9ab88';
  for (const l of lines) { y += 15 * r; ctx.fillText(l, x0, y); }
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG'))), 'image/png'));
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
