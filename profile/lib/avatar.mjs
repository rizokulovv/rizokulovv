// Turns the profile photo into a 40x40 grid of cells: { bg, lum } per cell.
// bg  = true when the cell is plain background (drawn as an empty square)
// lum = 0..1 brightness of the subject in that cell (after contrast stretch)
import sharp from 'sharp';

const GRID = 40;
const RES = 400; // working resolution, 10x10 pixels per cell

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const loadCrop = async (file, crop) => {
  const oriented = await sharp(file).rotate().toBuffer();
  const { width: W, height: H } = await sharp(oriented).metadata();
  const size = Math.round(crop.size * W);
  const left = clamp(Math.round(crop.x * W), 0, W - size);
  const top = clamp(Math.round(crop.y * H), 0, H - size);
  const { data } = await sharp(oriented)
    .extract({ left, top, width: size, height: Math.min(size, H - top) })
    .resize(RES, RES, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data; // RGB, RES*RES*3
};

const grayOf = (rgb) => {
  const g = new Float32Array(RES * RES);
  for (let i = 0; i < g.length; i++) {
    g[i] = (0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]) / 255;
  }
  return g;
};

// Sobel gradient magnitude and local standard deviation (5x5).
const edgeAndTexture = (g) => {
  const grad = new Float32Array(RES * RES);
  const tex = new Float32Array(RES * RES);
  for (let y = 2; y < RES - 2; y++) {
    for (let x = 2; x < RES - 2; x++) {
      const i = y * RES + x;
      const gx =
        -g[i - RES - 1] - 2 * g[i - 1] - g[i + RES - 1] + g[i - RES + 1] + 2 * g[i + 1] + g[i + RES + 1];
      const gy =
        -g[i - RES - 1] - 2 * g[i - RES] - g[i - RES + 1] + g[i + RES - 1] + 2 * g[i + RES] + g[i + RES + 1];
      grad[i] = Math.hypot(gx, gy);
      let s = 0;
      let s2 = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const v = g[i + dy * RES + dx];
          s += v;
          s2 += v * v;
        }
      }
      const mean = s / 25;
      tex[i] = Math.sqrt(Math.max(0, s2 / 25 - mean * mean));
    }
  }
  return { grad, tex };
};

// Background = smooth, low-edge, low-texture region reachable from the top, left and right borders.
const findBackground = (rgb, g) => {
  const { grad, tex } = edgeAndTexture(g);
  const bg = new Uint8Array(RES * RES);
  const queue = [];
  const GRAD_MAX = 0.085;
  const TEX_MAX = 0.02;
  const push = (x, y) => {
    const i = y * RES + x;
    if (bg[i]) return;
    if (grad[i] > GRAD_MAX || tex[i] > TEX_MAX) return;
    bg[i] = 1;
    queue.push(i);
  };
  for (let x = 0; x < RES; x++) push(x, 0);
  for (let y = 0; y < RES; y++) {
    push(0, y);
    push(RES - 1, y);
  }
  // The bottom edge holds the neck, so only its outer fifths may seed the background.
  for (let x = 0; x < RES; x++) {
    if (x < RES * 0.2 || x > RES * 0.8) push(x, RES - 1);
  }
  while (queue.length) {
    const i = queue.pop();
    const x = i % RES;
    const y = (i - x) / RES;
    if (x > 0) push(x - 1, y);
    if (x < RES - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < RES - 1) push(x, y + 1);
  }
  return bg;
};

const percentile = (sorted, p) => sorted[clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1)];

export const buildAvatarGrid = async ({ file, crop, removeBackground = true }) => {
  const rgb = await loadCrop(file, crop);
  const g = grayOf(rgb);
  const bgMask = removeBackground ? findBackground(rgb, g) : new Uint8Array(RES * RES);
  const cell = RES / GRID;

  const cells = [];
  for (let cy = 0; cy < GRID; cy++) {
    for (let cx = 0; cx < GRID; cx++) {
      let bgCount = 0;
      let sum = 0;
      let fg = 0;
      for (let y = 0; y < cell; y++) {
        for (let x = 0; x < cell; x++) {
          const i = (cy * cell + y) * RES + cx * cell + x;
          if (bgMask[i]) bgCount++;
          else {
            sum += g[i];
            fg++;
          }
        }
      }
      const isBg = bgCount / (cell * cell) > 0.5;
      cells.push({ cx, cy, bg: isBg, lum: fg ? sum / fg : 0 });
    }
  }

  // Portrait vignette: shoulders and collar at the bottom corners are not part of the face.
  for (const c of cells) {
    if (c.cy >= GRID * 0.82 && Math.abs(c.cx - (GRID - 1) / 2) > GRID * 0.17) c.bg = true;
  }
  // Drop isolated specks (a cell with fewer than two neighbours of the subject).
  const at = (x, y) => cells[y * GRID + x];
  for (const c of cells) {
    if (c.bg) continue;
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const o = at(clamp(c.cx + dx, 0, GRID - 1), clamp(c.cy + dy, 0, GRID - 1));
      if (o !== c && !o.bg) n++;
    }
    if (n < 2) c.bg = true;
  }

  // Contrast: stretch the subject's brightness, then blend with histogram equalisation
  // so skin, hair and shadows land on different shades.
  const subject = cells.filter((c) => !c.bg).map((c) => c.lum).sort((a, b) => a - b);
  if (subject.length) {
    const lo = percentile(subject, 0.03);
    const hi = percentile(subject, 0.97);
    for (const c of cells) {
      if (c.bg) continue;
      const stretched = clamp((c.lum - lo) / (hi - lo || 1), 0, 1);
      let below = 0;
      for (const v of subject) if (v < c.lum) below++;
      const equalised = below / subject.length;
      c.lum = clamp(0.5 * stretched + 0.5 * equalised, 0, 1);
    }
  }
  // 8-bit brightness, so a saved grid renders exactly like the photo does.
  for (const c of cells) c.lum = c.bg ? 0 : Math.round(c.lum * 255) / 255;
  return cells;
};

// The grid is small enough to keep as text (profile/avatar-grid.json): one row per line,
// two hex digits of brightness per cell, "--" for background. Lets the cards build without the photo.
export const encodeGrid = (cells) =>
  Array.from({ length: GRID }, (_, y) =>
    cells
      .slice(y * GRID, (y + 1) * GRID)
      .map((c) => (c.bg ? '--' : Math.round(c.lum * 255).toString(16).padStart(2, '0')))
      .join(''),
  );

export const decodeGrid = (rows) =>
  rows.flatMap((row, cy) =>
    Array.from({ length: GRID }, (_, cx) => {
      const v = row.slice(cx * 2, cx * 2 + 2);
      return { cx, cy, bg: v === '--', lum: v === '--' ? 0 : parseInt(v, 16) / 255 };
    }),
  );
