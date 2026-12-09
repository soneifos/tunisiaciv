// Hand-drawn marks for the terrain classes, laid over the class colours in the Terrain view
// (dunes on desert, chevrons on mountains, tree crowns on forest…). Transparent tiles, so the
// colour of the class (colors.ts TERRAIN_STYLE) shows through; decoration only.
const N = 48; // tile size in canvas pixels (pixelRatio 2 -> 24 css px)

type Draw = (ctx: CanvasRenderingContext2D) => void;
const ink = (a: number) => `rgba(59, 42, 23, ${a})`;
const light = (a: number) => `rgba(255, 248, 225, ${a})`;

function stroke(ctx: CanvasRenderingContext2D, color: string, w: number, path: () => void) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  path();
  ctx.stroke();
}
const wave = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + w / 4, y - h, x + w / 2, y);
  ctx.quadraticCurveTo(x + (3 * w) / 4, y + h, x + w, y);
};

const DRAW: Record<string, Draw> = {
  // dune crests with a shaded lee side
  desert: (ctx) => {
    for (const [x, y] of [[6, 16], [26, 36]]) {
      stroke(ctx, ink(0.42), 2.2, () => { ctx.moveTo(x, y + 6); ctx.quadraticCurveTo(x + 8, y - 4, x + 18, y + 4); });
      stroke(ctx, light(0.6), 1.4, () => { ctx.moveTo(x + 1, y + 4); ctx.quadraticCurveTo(x + 8, y - 5, x + 15, y + 1); });
    }
    ctx.fillStyle = ink(0.18);
    for (const [x, y] of [[36, 10], [12, 40], [42, 22], [4, 30]]) ctx.fillRect(x, y, 1.6, 1.6);
  },
  // peaks: chevrons, lit side and snow-free shadow side
  mountains: (ctx) => {
    for (const [x, y, s] of [[8, 22, 9], [28, 40, 8], [30, 14, 6]]) {
      ctx.fillStyle = ink(0.55);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + s, y - s * 1.4); ctx.lineTo(x + 2 * s, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = light(0.5);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + s, y - s * 1.4); ctx.lineTo(x + s * 0.8, y); ctx.closePath(); ctx.fill();
    }
  },
  // rounded hills
  hills: (ctx) => {
    for (const [x, y] of [[6, 20], [24, 38], [28, 12]]) {
      stroke(ctx, ink(0.5), 2.2, () => { ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 8, y - 11, x + 16, y); });
      stroke(ctx, light(0.55), 1.4, () => { ctx.moveTo(x + 2, y - 1); ctx.quadraticCurveTo(x + 6, y - 7, x + 9, y - 6); });
    }
  },
  // tree crowns with a highlight
  forest: (ctx) => {
    for (const [x, y, r] of [[10, 12, 5], [30, 10, 4.5], [20, 28, 5.5], [40, 32, 4.5], [8, 40, 4.5]]) {
      ctx.fillStyle = 'rgba(10, 40, 12, 0.45)';
      ctx.beginPath(); ctx.arc(x, y + 1.5, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(120, 190, 100, 0.45)';
      ctx.beginPath(); ctx.arc(x - 1.2, y - 0.5, r * 0.55, 0, Math.PI * 2); ctx.fill();
    }
  },
  // tufts of grass
  grassland: (ctx) => {
    for (const [x, y] of [[8, 14], [30, 10], [20, 30], [40, 36], [6, 42]]) {
      stroke(ctx, 'rgba(30, 80, 15, 0.6)', 1.5, () => {
        ctx.moveTo(x, y); ctx.lineTo(x - 2, y - 6);
        ctx.moveTo(x + 2, y); ctx.lineTo(x + 2.5, y - 7);
        ctx.moveTo(x + 4, y); ctx.lineTo(x + 6, y - 5);
      });
    }
  },
  // furrowed fields: short parallel rows in two directions
  plains: (ctx) => {
    for (let i = 0; i < 4; i++) stroke(ctx, ink(0.32), 1.4, () => { ctx.moveTo(4, 6 + i * 4); ctx.lineTo(20, 6 + i * 4); });
    for (let i = 0; i < 4; i++) stroke(ctx, ink(0.32), 1.4, () => { ctx.moveTo(28 + i * 4, 26); ctx.lineTo(28 + i * 4, 42); });
    ctx.fillStyle = ink(0.22);
    for (const [x, y] of [[30, 8], [38, 12], [34, 16], [8, 32], [14, 38], [6, 42]]) ctx.fillRect(x, y, 1.6, 1.6);
  },
  // palms: trunk and fronds
  oasis: (ctx) => {
    for (const [x, y] of [[12, 22], [34, 40]]) {
      stroke(ctx, 'rgba(70, 45, 20, 0.6)', 1.6, () => { ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 1, y - 6, x, y - 11); });
      stroke(ctx, 'rgba(20, 80, 40, 0.7)', 1.6, () => {
        for (const [dx, dy] of [[-6, -1], [6, -1], [-5, -6], [5, -6]]) { ctx.moveTo(x, y - 11); ctx.quadraticCurveTo(x + dx / 2, y - 14, x + dx, y - 11 - dy / 2 + dy); }
      });
    }
  },
  // salt crust: cracked polygons
  salt_flat: (ctx) => {
    stroke(ctx, 'rgba(110, 100, 85, 0.55)', 1.2, () => {
      ctx.moveTo(2, 12); ctx.lineTo(14, 8); ctx.lineTo(24, 16); ctx.lineTo(36, 10); ctx.lineTo(46, 14);
      ctx.moveTo(14, 8); ctx.lineTo(12, 2);
      ctx.moveTo(24, 16); ctx.lineTo(22, 30); ctx.lineTo(8, 34); ctx.lineTo(4, 46);
      ctx.moveTo(22, 30); ctx.lineTo(38, 34); ctx.lineTo(44, 46);
      ctx.moveTo(38, 34); ctx.lineTo(40, 22); ctx.lineTo(36, 10);
    });
  },
  // open water: ripples
  lake: (ctx) => {
    for (const [x, y] of [[6, 14], [24, 30], [8, 42]]) stroke(ctx, light(0.4), 1.4, () => wave(ctx, x, y, 16, 3));
  },
  coast: (ctx) => {
    for (const [x, y] of [[6, 16], [26, 36]]) stroke(ctx, light(0.55), 1.4, () => wave(ctx, x, y, 16, 3));
  },
};

export const TEXTURED = Object.keys(DRAW);

export function terrainTexture(kind: string): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  DRAW[kind]?.(ctx);
  return ctx.getImageData(0, 0, N, N);
}

/** the texture on its class colour, for the legend swatches */
export function textureURL(kind: string, color: string): string {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, N, N);
  DRAW[kind]?.(ctx);
  return c.toDataURL();
}
