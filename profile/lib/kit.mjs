// Shared helpers: palette, SVG card builder with embedded font subsetting, animation helpers.
import fs from 'node:fs/promises';
import subsetFont from 'subset-font';

const FONT_DIR = new URL('../node_modules/@fontsource/jetbrains-mono/files/', import.meta.url);
let fontCache;
const loadFonts = async () =>
  (fontCache ??= {
    400: await fs.readFile(new URL('jetbrains-mono-latin-400-normal.woff2', FONT_DIR)),
    700: await fs.readFile(new URL('jetbrains-mono-latin-700-normal.woff2', FONT_DIR)),
  });

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const num = (v) => String(Math.round(v * 100) / 100);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const CHAR_W = 0.6; // JetBrains Mono advance width in em
export const textWidth = (str, size) => [...str].length * CHAR_W * size;

export const hashStr = (s) => {
  let h = 2166136261;
  for (const ch of String(s)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

export const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export const fmtNum = (n) => {
  if (n >= 100000) return `${Math.round(n / 1000)}k`;
  if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return n.toLocaleString('en-US');
};

const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbToHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
export const mixHex = (a, b, t) => {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex(A.map((v, i) => v + (B[i] - v) * t));
};

export const makePalette = (theme, mode) => {
  const t = theme[mode];
  const ramp = t.ramp;
  // 7 shades from the first filled level to the full level, for the photo.
  const shades7 = Array.from({ length: 7 }, (_, i) => {
    const f = (i / 6) * 3;
    const seg = Math.min(2, Math.floor(f));
    return mixHex(ramp[1 + seg], ramp[2 + seg], f - seg);
  });
  return {
    mode,
    card: t.card,
    border: t.border,
    text: t.text,
    muted: t.muted,
    ramp,
    empty: ramp[0],
    accent: ramp[3],
    strong: ramp[4],
    shades7,
  };
};

// Build @keyframes from [seconds, css, easing?] stops.
export const kf = (name, T, stops) =>
  `@keyframes ${name}{${stops
    .map(([t, css, ease]) => `${((t / T) * 100).toFixed(2)}%{${css}${ease ? `;animation-timing-function:${ease}` : ''}}`)
    .join('')}}`;

export const SPRING = 'cubic-bezier(.34,1.56,.64,1)';
export const POP_HIDDEN = 'opacity:0;transform:scale(0)';
export const POP_SHOWN = 'opacity:1;transform:scale(1)';
export const RISE_HIDDEN = 'opacity:0;transform:translateY(14px)';
export const SLIDE_HIDDEN = 'opacity:0;transform:translateX(-18px)';
export const DROP_HIDDEN = 'opacity:0;transform:translateY(-40px)';
export const SHOWN = 'opacity:1;transform:none';

export class Card {
  constructor({ w, h, p, T = 12 }) {
    this.w = w;
    this.h = h;
    this.p = p;
    this.T = T;
    this.body = [];
    this.defs = [];
    this.css = [];
    this.delays = new Set();
    this.chars = { 400: new Set(), 700: new Set() };
  }

  add(s) {
    this.body.push(s);
  }

  style(s) {
    this.css.push(s);
  }

  // Delay class: quantised to 50 ms so that thousands of squares share a few rules.
  d(sec) {
    const n = Math.max(0, Math.round(sec / 0.05));
    this.delays.add(n);
    return `d${n}`;
  }

  // One looping animation: builds over dIn, holds until tOut, clears over dOut, waits, repeats.
  cycle(name, { hidden, shown, dIn = 0.5, tOut, dOut = 0.5, easeIn = 'ease-out', easeOut = 'ease-in' }) {
    this.css.push(
      kf(name, this.T, [
        [0, hidden, easeIn],
        [dIn, shown],
        [tOut, shown, easeOut],
        [tOut + dOut, hidden],
        [this.T, hidden],
      ]),
    );
    this.css.push(`.${name}{animation:${name} ${this.T}s linear infinite both}`);
  }

  keyframes(name, stops) {
    this.css.push(kf(name, this.T, stops));
    this.css.push(`.${name}{animation:${name} ${this.T}s linear infinite both}`);
  }

  rect(x, y, w, h, { rx = 0, fill, stroke, sw, cls, op } = {}) {
    return `<rect${cls ? ` class="${cls}"` : ''} x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"${
      rx ? ` rx="${num(rx)}"` : ''
    }${fill ? ` fill="${fill}"` : ''}${stroke ? ` stroke="${stroke}" stroke-width="${sw ?? 2}"` : ''}${
      op !== undefined ? ` opacity="${op}"` : ''
    }/>`;
  }

  text(x, y, str, { size = 22, fill = this.p.text, weight = 400, anchor, cls, op } = {}) {
    for (const ch of str) this.chars[weight].add(ch);
    return `<text${cls ? ` class="${cls}"` : ''} x="${num(x)}" y="${num(y)}" font-size="${size}"${
      weight === 700 ? ' font-weight="700"' : ''
    }${anchor ? ` text-anchor="${anchor}"` : ''} fill="${fill}"${op !== undefined ? ` opacity="${op}"` : ''}>${esc(str)}</text>`;
  }

  // Terminal-style title bar with three little squares and a path.
  titleBar(path, { sample = false } = {}) {
    const { p } = this;
    let s = '';
    [p.ramp[2], p.ramp[3], p.ramp[4]].forEach((col, i) => {
      s += this.rect(34 + i * 22, 26, 14, 14, { rx: 3, fill: col, cls: `o pop ${this.d(i * 0.12)}` });
    });
    s += this.text(34 + 3 * 22 + 10, 39, path, { size: 20, fill: p.muted });
    if (sample) {
      const label = 'Sample data';
      const w = textWidth(label, 18) + 28;
      s += this.rect(this.w - 34 - w, 20, w, 28, { rx: 14, stroke: p.border, sw: 2, fill: 'none' });
      s += this.text(this.w - 34 - w / 2, 40, label, { size: 18, fill: p.muted, anchor: 'middle' });
    }
    this.add(s);
  }

  async render(label) {
    const fonts = await loadFonts();
    const faces = [];
    for (const w of [400, 700]) {
      const chars = [...this.chars[w]].join('');
      if (!chars) continue;
      const buf = await subsetFont(fonts[w], `${chars} `, { targetFormat: 'woff2' });
      faces.push(
        `@font-face{font-family:JB;font-weight:${w};src:url(data:font/woff2;base64,${buf.toString('base64')}) format('woff2')}`,
      );
    }
    const delays = [...this.delays]
      .sort((a, b) => a - b)
      .map((n) => `.d${n}{animation-delay:${num(n * 0.05)}s}`)
      .join('');
    const frame = `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="14" fill="${this.p.card}" stroke="${this.p.border}" stroke-width="2"/>`;
    const base =
      'text{font-family:JB,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}.o{transform-box:fill-box;transform-origin:center}';
    const reduced = '@media (prefers-reduced-motion:reduce){*{animation:none!important}}';
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${esc(label)}">` +
      `<title>${esc(label)}</title><style>${faces.join('')}${base}${this.css.join('')}${delays}${reduced}</style>` +
      (this.defs.length ? `<defs>${this.defs.join('')}</defs>` : '') +
      frame +
      this.body.join('') +
      '</svg>\n'
    );
  }
}
