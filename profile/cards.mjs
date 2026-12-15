// The cards. Each function takes the shared context and a palette and returns a Card.
import crypto from 'node:crypto';
import {
  Card, num, textWidth, hashStr, rng, fmtNum, clamp,
  SPRING, POP_HIDDEN, POP_SHOWN, RISE_HIDDEN, SLIDE_HIDDEN, DROP_HIDDEN, SHOWN,
} from './lib/kit.mjs';
import { layoutPixelText } from './lib/pixel-font.mjs';
import { iconMarkup } from './lib/icons.mjs';
import { computeStreaks, toWeeks, monthOf, fmtRange, allocateSquares, logBlocks } from './lib/data.mjs';

// Every card starts with the same building blocks: pop, rise, and the colour classes.
const base = (w, h, T, p, tOut, { tight = false } = {}) => {
  const c = new Card({ w, h, p, T });
  c.cycle('pop', { hidden: POP_HIDDEN, shown: POP_SHOWN, dIn: 0.5, tOut, dOut: 0.5, easeIn: SPRING });
  c.cycle('rise', { hidden: RISE_HIDDEN, shown: SHOWN, dIn: 0.7, tOut, dOut: tight ? 0.4 : 0.5 });
  p.ramp.forEach((col, i) => c.style(`.l${i}{fill:${col}}`));
  return c;
};

const wrap = (str, maxChars, maxLines) => {
  const lines = [];
  let line = '';
  for (const word of str.split(/\s+/)) {
    if (!line) line = word;
    else if (line.length + 1 + word.length <= maxChars) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].slice(0, maxChars - 3).trimEnd()}...`;
    return kept;
  }
  return lines;
};

const fit = (str, size, maxWidth, min = 16) => clamp(Math.min(size, maxWidth / (0.6 * [...str].length)), min, size);

/* 1. HEADER ------------------------------------------------------------- */
export const header = (ctx, p) => {
  const { cfg, avatar } = ctx;
  const W = 1280;
  const H = 420;
  const c = base(W, H, 13, p, 10.4);
  p.shades7.forEach((col, i) => c.style(`.s${i}{fill:${col}}`));
  c.style(`.e{fill:${p.empty}}`);

  // Photo: 40x40 squares. Light mode: shadows are the deepest red. Dark mode: highlights are the brightest.
  const AV = { x: 40, y: 30, pitch: 9, size: 7.8 };
  let av = '';
  for (const cell of avatar) {
    const x = AV.x + cell.cx * AV.pitch;
    const y = AV.y + cell.cy * AV.pitch;
    if (!cell.bg) {
      const intensity = p.mode === 'dark' ? cell.lum : 1 - cell.lum;
      const idx = Math.min(6, Math.floor(intensity * 7));
      const dist = Math.hypot(cell.cx - 19.5, cell.cy - 19.5) / 27.6;
      av += c.rect(x, y, AV.size, AV.size, { rx: 1.7, cls: `o pop s${idx} ${c.d(dist * 1.8)}` });
    }
  }
  // The empty squares are one repeating pattern, so the grid is there before the face builds.
  c.defs.push(
    `<pattern id="eg" width="${AV.pitch}" height="${AV.pitch}" patternUnits="userSpaceOnUse"><rect width="${AV.size}" height="${AV.size}" rx="1.7" fill="${p.empty}"/></pattern>`,
  );
  c.add(c.rect(AV.x, AV.y, 40 * AV.pitch, 40 * AV.pitch, { fill: 'url(#eg)' }));
  c.add(`<g>${av}</g>`);

  // Name: a contribution graph that lights up the letters.
  const word = layoutPixelText(cfg.name);
  const cols = word.cols + 4;
  const NX = 446;
  const NW = 794;
  const pitch = Math.min(26, NW / cols);
  const gap = Math.max(3, pitch * 0.16);
  const size = pitch - gap;
  const NY = 92;
  const nameSet = new Set(word.cells.map(([col, row]) => `${col + 2},${row}`));
  const rand = rng(hashStr(cfg.name));
  let noise = '';
  let lit = '';
  let clip = '';
  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < 7; row++) {
      const r = rand();
      const lvl = r < 0.3 ? 0 : r < 0.55 ? 1 : r < 0.75 ? 2 : r < 0.9 ? 3 : 4;
      const x = NX + col * pitch;
      const y = NY + row * pitch;
      noise += c.rect(x, y, size, size, { rx: size * 0.2, cls: `o noise l${lvl}` });
      if (nameSet.has(`${col},${row}`)) {
        lit += c.rect(x, y, size, size, { rx: size * 0.2, cls: `o pop l4 ${c.d(1.5 + (col / cols) * 2.2)}` });
        clip += c.rect(x, y, size, size);
      }
    }
  }
  c.style('.noise{opacity:.3}');
  c.keyframes('noise', [
    [0, 'opacity:1'],
    [1.4, 'opacity:1', 'ease-in-out'],
    [3.6, 'opacity:.3'],
    [10.4, 'opacity:.3', 'ease-in-out'],
    [11.8, 'opacity:1'],
    [c.T, 'opacity:1'],
  ]);
  c.add(`<g>${noise}</g><g>${lit}</g>`);

  // A soft light sweeps across the lit squares, twice per loop.
  const gridW = cols * pitch;
  const glow = p.mode === 'dark' ? '#FFFFFF' : '#FFB4AC';
  c.defs.push(`<clipPath id="nc">${clip}</clipPath>`);
  c.defs.push(
    `<linearGradient id="sw" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${glow}" stop-opacity="0"/><stop offset=".5" stop-color="${glow}" stop-opacity=".6"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></linearGradient>`,
  );
  const off = 'transform:translateX(0);opacity:0';
  const on = 'transform:translateX(0);opacity:1';
  const end = `transform:translateX(${num(gridW + 200)}px);opacity:1`;
  c.style('.sweep{opacity:0}');
  c.keyframes('sweep', [
    [0, off], [3.99, off], [4.0, on, 'linear'], [5.9, end], [5.91, off],
    [7.99, off], [8.0, on, 'linear'], [9.9, end], [9.91, off], [c.T, off],
  ]);
  c.add(
    `<g clip-path="url(#nc)">${c.rect(NX - 190, NY - 8, 150, 7 * pitch + 16, { cls: 'sweep', fill: 'url(#sw)' })}</g>`,
  );

  // Words under the name.
  const roleSize = fit(cfg.role, 32, NW);
  const textY = NY + 7 * pitch + 50;
  c.add(`<g class="rise ${c.d(0.6)}">${c.text(NX, 62, '~/profile/README.md', { size: 20, fill: p.muted })}</g>`);
  c.add(`<g class="rise ${c.d(1.2)}">${c.text(NX, textY, cfg.role, { size: roleSize, weight: 700, fill: p.text })}</g>`);
  if (cfg.tagline) {
    c.add(`<g class="rise ${c.d(1.5)}">${c.text(NX, textY + 38, cfg.tagline, { size: fit(cfg.tagline, 24, NW), fill: p.muted })}</g>`);
  }
  c.add(
    `<g class="rise ${c.d(1.8)}">${c.rect(NX, textY + 62, 14, 14, { rx: 3, fill: p.accent })}${c.text(NX + 28, textY + 76, cfg.location, { size: 22, fill: p.muted })}</g>`,
  );
  return c;
};

/* 2. ABOUT: a git log --graph panel ------------------------------------- */
export const about = (ctx, p) => {
  const rows = ctx.aboutRows;
  const n = rows.length;
  const W = 1280;
  const ROW = 66;
  const first = 160;
  const cursorY = first + n * ROW;
  const H = cursorY + 52;
  const c = base(W, H, 12, p, 9.6);
  c.cycle('slide', { hidden: SLIDE_HIDDEN, shown: SHOWN, dIn: 0.6, tOut: 9.6, dOut: 0.5 });
  c.titleBar('~/about.log', { sample: ctx.aboutSample });
  c.add(`<g class="rise ${c.d(0.1)}">${c.text(40, 108, '$', { size: 26, weight: 700, fill: p.strong })}${c.text(68, 108, 'git log --graph --oneline', { size: 26 })}</g>`);

  const step = 0.55;
  const t0 = 0.6;
  if (n > 1) {
    c.style('.grow{transform-box:fill-box;transform-origin:50% 0}');
    c.keyframes('grow', [
      [0, 'transform:scaleY(0)', 'linear'],
      [(n - 1) * step, 'transform:scaleY(1)'],
      [9.6, 'transform:scaleY(1)', 'ease-in'],
      [10.2, 'transform:scaleY(0)'],
      [c.T, 'transform:scaleY(0)'],
    ]);
    c.add(c.rect(63, first - 7, 4, (n - 1) * ROW, { fill: p.ramp[2], cls: `grow ${c.d(t0)}` }));
  }
  rows.forEach((row, i) => {
    const y = first + i * ROW;
    const d = c.d(t0 + i * step);
    const hash = crypto.createHash('sha1').update(row.message).digest('hex').slice(0, 7);
    let x = 100;
    let s = c.rect(56, y - 16, 18, 18, { rx: 4, fill: i === 0 ? p.strong : p.accent, cls: `o pop ${d}` });
    s += `<g class="slide ${d}">`;
    s += c.text(x, y, hash, { size: 24, fill: p.accent });
    x += 7 * 14.4 + 16;
    if (i === 0) {
      const head = '(HEAD -> main)';
      s += c.text(x, y, head, { size: 24, weight: 700, fill: p.strong });
      x += head.length * 14.4 + 16;
    }
    const dateW = textWidth(row.date, 20);
    const room = W - 40 - dateW - 28 - x;
    const size = fit(row.message, 24, room, 18);
    s += c.text(x, y, row.message, { size, fill: p.text });
    s += c.text(W - 40, y, row.date, { size: 20, fill: p.muted, anchor: 'end' });
    s += '</g>';
    c.add(s);
  });
  c.style('@keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}.blink{animation:blink 1.1s steps(1) infinite}');
  c.add(
    `<g class="rise ${c.d(t0 + n * step)}">${c.text(40, cursorY, '$', { size: 26, weight: 700, fill: p.strong })}${c.rect(70, cursorY - 22, 14, 28, { fill: p.accent, cls: 'blink' })}</g>`,
  );
  return c;
};

/* 3. STACK -------------------------------------------------------------- */
export const stack = (ctx, p) => {
  const items = ctx.cfg.stack.slice(0, 16);
  const W = 1280;
  const TILE_W = 136;
  const TILE_H = 150;
  const rowsN = Math.ceil(items.length / 8);
  const H = 76 + rowsN * TILE_H + (rowsN - 1) * 16 + 40;
  const c = base(W, H, 13, p, 10.2);
  c.cycle('flip', {
    hidden: 'opacity:0;transform:scaleX(0)',
    shown: 'opacity:1;transform:scaleX(1)',
    dIn: 0.6,
    tOut: 10.2,
    dOut: 0.5,
    easeIn: 'cubic-bezier(.2,.8,.2,1)',
  });
  c.titleBar('~/stack');
  items.forEach((item, i) => {
    const x = 40 + (i % 8) * (TILE_W + 16);
    const y = 76 + Math.floor(i / 8) * (TILE_H + 16);
    let s = `<g class="o flip ${c.d(0.3 + i * 0.13)}">`;
    s += c.rect(x, y, TILE_W, TILE_H, { rx: 14, fill: p.empty, stroke: p.border, sw: 2 });
    s += iconMarkup(item.icon, { x: x + (TILE_W - 56) / 2, y: y + 24, size: 56, color: p.accent });
    s += c.text(x + TILE_W / 2, y + TILE_H - 24, item.name, {
      size: fit(item.name, 21, TILE_W - 16, 14),
      weight: 700,
      anchor: 'middle',
    });
    s += '</g>';
    c.add(s);
  });
  return c;
};

/* 4. STATS: towers of blocks -------------------------------------------- */
export const stats = (ctx, p) => {
  const { totals } = ctx.data;
  const W = 630;
  const H = 360;
  const c = base(W, H, 11, p, 8.4);
  c.cycle('drop', { hidden: DROP_HIDDEN, shown: SHOWN, dIn: 0.55, tOut: 8.4, dOut: 0.5, easeIn: 'cubic-bezier(.3,1.3,.5,1)' });
  c.titleBar('~/stats', { sample: ctx.data.sample });
  const items = [
    ['commits', totals.commits],
    ['PRs', totals.pullRequests],
    ['issues', totals.issues],
    ['stars', totals.stars],
    ['repos', totals.repos],
  ];
  const colW = (W - 60) / 5;
  const baseY = 280;
  items.forEach(([label, value], i) => {
    const cx = 30 + colW * i + colW / 2;
    const blocks = value > 0 ? logBlocks(value) : 1;
    let s = '';
    for (let r = 0; r < blocks; r++) {
      const level = value > 0 ? 2 + Math.min(2, Math.floor((r / 10) * 3)) : 0;
      s += c.rect(cx - 31, baseY - (r + 1) * 20, 62, 17, { rx: 3, cls: `drop l${level} ${c.d(0.3 + i * 0.18 + r * 0.07)}` });
    }
    s += `<g class="rise ${c.d(0.3 + i * 0.18 + blocks * 0.07 + 0.1)}">${c.text(cx, baseY - blocks * 20 - 12, fmtNum(value), { size: 26, weight: 700, anchor: 'middle', fill: p.strong })}</g>`;
    s += c.text(cx, baseY + 36, label, { size: 20, anchor: 'middle', fill: p.muted });
    c.add(s);
  });
  c.add(c.rect(34, baseY + 4, W - 68, 2, { fill: p.border }));
  c.add(c.text(W - 34, H - 16, 'log scale', { size: 18, anchor: 'end', fill: p.muted }));
  return c;
};

/* 5. LANGUAGES: 100 squares ---------------------------------------------- */
export const languages = (ctx, p) => {
  const W = 630;
  const H = 360;
  const c = base(W, H, 12, p, 9.2);
  c.titleBar('~/languages', { sample: ctx.data.sample });
  const items = allocateSquares(ctx.data.languages);
  const colorOf = (item, i) => (item.other ? 0 : 4 - Math.min(3, i));
  const GX = 40;
  const GY = 80;
  const PITCH = 25;
  const SIZE = 21;
  let empty = '';
  for (let i = 0; i < 100; i++) {
    empty += c.rect(GX + (i % 10) * PITCH, GY + Math.floor(i / 10) * PITCH, SIZE, SIZE, { rx: 4, cls: 'l0' });
  }
  c.add(`<g>${empty}</g>`);
  let filled = '';
  let idx = 0;
  items.forEach((item, li) => {
    item.startDelay = 0.3 + idx * 0.026;
    for (let k = 0; k < item.squares; k++, idx++) {
      filled += c.rect(GX + (idx % 10) * PITCH, GY + Math.floor(idx / 10) * PITCH, SIZE, SIZE, {
        rx: 4,
        cls: `o pop l${colorOf(item, li)} ${c.d(0.3 + idx * 0.026)}`,
      });
    }
  });
  c.add(`<g>${filled}</g>`);
  items.forEach((item, li) => {
    const y = 112 + li * 46;
    const pct = `${item.squares}%`;
    let s = `<g class="rise ${c.d(item.startDelay)}">`;
    s += c.rect(332, y - 17, 20, 20, { rx: 4, cls: `l${colorOf(item, li)}`, stroke: item.other ? p.border : undefined, sw: 2 });
    s += c.text(364, y, item.name, { size: 22, fill: p.text });
    s += c.text(W - 34, y, pct, { size: 22, weight: 700, anchor: 'end', fill: p.strong });
    s += '</g>';
    c.add(s);
  });
  c.add(c.text(W - 34, H - 18, '1 square = 1% of code', { size: 18, anchor: 'end', fill: p.muted }));
  return c;
};

/* 6. STREAK -------------------------------------------------------------- */
export const streak = (ctx, p) => {
  const { days, total } = ctx.data.calendar;
  const weeks = toWeeks(days);
  const { current, longest } = computeStreaks(days);
  const W = 1280;
  const H = 360;
  const T = 14;
  const c = base(W, H, T, p, 11.8);
  c.titleBar('~/contributions', { sample: ctx.data.sample });

  const GX = 40;
  const GY = 140;
  const pitch = 880 / weeks.length;
  const gap = Math.max(2.5, pitch * 0.18);
  const size = pitch - gap;

  // Month labels
  let lastCol = -10;
  let lastMonth = '';
  weeks.forEach((week, col) => {
    const m = monthOf(week[0].date);
    // Like GitHub: no label for a month that only shows one or two columns at an edge.
    const nextChange = weeks.findIndex((w, k) => k > col && monthOf(w[0].date) !== m);
    const span = nextChange === -1 ? weeks.length - col : nextChange - col;
    if (m !== lastMonth && col - lastCol >= 4 && span >= 3) {
      c.add(c.text(GX + col * pitch, GY - 16, m, { size: 18, fill: p.muted }));
      lastCol = col;
    }
    lastMonth = m;
  });

  // The year
  const streakDates = new Set();
  if (longest.length) for (const d of days) if (d.date >= longest.start && d.date <= longest.end) streakDates.add(d.date);
  let cells = '';
  const pos = new Map();
  weeks.forEach((week, col) => {
    for (const d of week) {
      const x = GX + col * pitch;
      const y = GY + d.weekday * pitch;
      pos.set(d.date, [x, y]);
      cells += c.rect(x, y, size, size, { rx: Math.max(2, size * 0.2), cls: `o pop l${d.level} ${c.d(col * 0.03)}` });
    }
  });
  c.add(`<g>${cells}</g>`);

  // The longest streak lights up day by day. A gate on the group clears it all together before the year clears.
  const list = [...streakDates].sort();
  const GATE_OPEN = 2.0;
  const GATE_CLOSE = 11.4;
  const step = Math.min(0.07, 2.4 / Math.max(1, list.length));
  const dMin = GATE_OPEN + 0.1;
  const dMax = dMin + step * Math.max(0, list.length - 1);
  const reset = (GATE_CLOSE + 0.5 - dMin + (T + GATE_OPEN - dMax)) / 2;
  c.keyframes('gate', [
    [0, 'opacity:0'], [GATE_OPEN - 0.1, 'opacity:0'], [GATE_OPEN, 'opacity:1'],
    [GATE_CLOSE, 'opacity:1', 'ease-in'], [GATE_CLOSE + 0.5, 'opacity:0'], [T, 'opacity:0'],
  ]);
  c.keyframes('lit', [
    [0, POP_HIDDEN, SPRING], [0.4, POP_SHOWN], [reset, POP_SHOWN], [reset + 0.01, POP_HIDDEN], [T, POP_HIDDEN],
  ]);
  let litCells = '';
  list.forEach((date, i) => {
    const [x, y] = pos.get(date);
    litCells += c.rect(x - 1, y - 1, size + 2, size + 2, {
      rx: Math.max(2, size * 0.24), fill: p.strong, stroke: p.text, sw: 1.8, cls: `o lit ${c.d(dMin + i * step)}`,
    });
  });
  c.add(`<g class="gate">${litCells}</g>`);

  // Legend
  const LY = GY + 7 * pitch + 38;
  let lg = c.text(GX, LY + 4, 'Less', { size: 18, fill: p.muted });
  const lx = GX + textWidth('Less', 18) + 14;
  p.ramp.forEach((_, i) => {
    lg += c.rect(lx + i * 24, LY - 12, 16, 16, { rx: 3, cls: `l${i}` });
  });
  lg += c.text(lx + 5 * 24 + 4, LY + 4, 'More', { size: 18, fill: p.muted });
  lg += c.rect(lx + 5 * 24 + 78, LY - 13, 18, 18, { rx: 4, fill: p.strong, stroke: p.text, sw: 1.8 });
  lg += c.text(lx + 5 * 24 + 106, LY + 4, 'longest streak', { size: 18, fill: p.muted });
  c.add(`<g class="rise ${c.d(1.2)}">${lg}</g>`);

  // Numbers
  const px = 968;
  const blocks = [
    [fmtNum(total), 'total contributions', 'past 12 months'],
    [String(current.length), 'current streak', fmtRange(current)],
    [String(longest.length), 'longest streak', fmtRange(longest)],
  ];
  blocks.forEach(([big, label, sub], i) => {
    const y = 70 + i * 88;
    c.add(
      `<g class="rise ${c.d(0.7 + i * 0.3)}">${c.text(px, y + 34, big, { size: 40, weight: 700, fill: p.strong })}${c.text(px, y + 58, label, { size: 20, fill: p.text })}${c.text(px, y + 80, sub, { size: fit(sub, 18, W - 34 - px, 14), fill: p.muted })}</g>`,
    );
  });
  return c;
};

/* 7. PROJECTS ------------------------------------------------------------ */
export const projectsHeading = (ctx, p) => {
  const W = 1280;
  const H = 130;
  const c = base(W, H, 11, p, 8.6);
  c.titleBar('~/projects');
  c.add(`<g class="rise ${c.d(0.2)}">${c.text(40, 106, 'Projects', { size: 46, weight: 700, fill: p.text })}</g>`);
  const rand = rng(hashStr('projects'));
  let s = '';
  for (let i = 0; i < 14; i++) {
    const lvl = 1 + Math.floor(rand() * 4);
    s += c.rect(W - 40 - 14 * 32 + i * 32, 66, 24, 24, { rx: 5, cls: `o pop l${lvl} ${c.d(0.3 + i * 0.08)}` });
  }
  c.add(s);
  return c;
};

export const projectCard = (ctx, p, i) => {
  const proj = ctx.cfg.projects[i];
  const W = 630;
  const H = 250;
  const c = base(W, H, 11 + (i % 2) * 0.6, p, 8.4 + (i % 2) * 0.6);
  const d0 = i * 0.12;
  c.add(`<g class="rise ${c.d(d0 + 0.2)}">${c.text(40, 70, proj.name.length > 20 ? `${proj.name.slice(0, 19)}...` : proj.name, { size: 32, weight: 700, fill: p.strong })}</g>`);

  // A little contribution graph, drawn from the repo name.
  const rand = rng(hashStr(proj.name));
  let deco = '';
  for (let col = 0; col < 6; col++) {
    for (let row = 0; row < 3; row++) {
      const r = rand();
      const lvl = r < 0.2 ? 0 : r < 0.45 ? 1 : r < 0.7 ? 2 : r < 0.9 ? 3 : 4;
      deco += c.rect(W - 40 - 6 * 15 + col * 15, 44 + row * 15, 12, 12, { rx: 3, cls: `o pop l${lvl} ${c.d(d0 + 0.3 + (col + row) * 0.07)}` });
    }
  }
  c.add(deco);

  const lines = wrap(proj.description, Math.floor((W - 80) / 13.2), 3);
  lines.forEach((line, k) => {
    c.add(`<g class="rise ${c.d(d0 + 0.5 + k * 0.15)}">${c.text(40, 118 + k * 34, line, { size: 22, fill: p.text })}</g>`);
  });

  let bottom = `<g class="rise ${c.d(d0 + 1.0)}">`;
  bottom += c.rect(40, 207, 16, 16, { rx: 4, fill: p.accent });
  bottom += c.text(66, 222, proj.language, { size: 20, fill: p.muted });
  bottom += '</g>';
  c.add(bottom);

  // Tags, right aligned.
  const tags = proj.tags.slice(0, 3);
  const widths = tags.map((t) => textWidth(t, 18) + 26);
  let x = W - 40 - widths.reduce((a, b) => a + b, 0) - (tags.length - 1) * 10;
  tags.forEach((tag, k) => {
    c.add(
      `<g class="o pop ${c.d(d0 + 1.1 + k * 0.12)}">${c.rect(x, 202, widths[k], 30, { rx: 15, stroke: p.border, sw: 2, fill: p.empty })}${c.text(x + widths[k] / 2, 223, tag, { size: 18, anchor: 'middle', fill: p.text })}</g>`,
    );
    x += widths[k] + 10;
  });
  return c;
};

/* 8. LINKS --------------------------------------------------------------- */
export const linkButton = (ctx, p, kind) => {
  const labels = { instagram: 'Instagram', github: 'GitHub', linkedin: 'LinkedIn', email: 'Email' };
  const icons = { instagram: 'instagram', github: 'github', linkedin: 'linkedin', email: 'mail' };
  const order = ['instagram', 'github', 'linkedin', 'email'];
  const W = 300;
  const H = 96;
  const c = base(W, H, 10 + order.indexOf(kind) * 0.7, p, 7.8 + order.indexOf(kind) * 0.7);
  const d0 = order.indexOf(kind) * 0.15;
  let s = `<g class="o pop ${c.d(d0)}">${c.rect(20, 20, 56, 56, { rx: 12, fill: p.empty, stroke: p.border, sw: 2 })}`;
  s += iconMarkup(icons[kind], { x: 34, y: 34, size: 28, color: p.accent });
  s += '</g>';
  c.add(s);
  c.add(`<g class="rise ${c.d(d0 + 0.3)}">${c.text(94, 50, labels[kind], { size: 26, weight: 700 })}</g>`);
  const rand = rng(hashStr(kind));
  let sq = '';
  for (let i = 0; i < 7; i++) {
    sq += c.rect(94 + i * 17, 62, 12, 12, { rx: 3, cls: `o pop l${1 + Math.floor(rand() * 4)} ${c.d(d0 + 0.5 + i * 0.09)}` });
  }
  c.add(sq);
  return c;
};

/* 9. FOOTER -------------------------------------------------------------- */
export const footer = (ctx, p) => {
  const W = 1280;
  const H = 190;
  const c = base(W, H, 12, p, 9.6);
  c.add(`<g class="rise ${c.d(0.2)}">${c.text(40, 62, '$', { size: 28, weight: 700, fill: p.strong })}${c.text(72, 62, 'git push origin main', { size: 28 })}</g>`);
  const COUNT = 48;
  let bar = '';
  for (let i = 0; i < COUNT; i++) {
    bar += c.rect(40 + i * 20, 92, 15, 26, { rx: 4, cls: `l0` });
  }
  c.add(`<g>${bar}</g>`);
  let fill = '';
  for (let i = 0; i < COUNT; i++) {
    fill += c.rect(40 + i * 20, 92, 15, 26, { rx: 4, cls: `o pop l${1 + Math.min(3, Math.floor((i / COUNT) * 4))} ${c.d(0.9 + i * 0.05)}` });
  }
  c.add(`<g>${fill}</g>`);
  c.add(`<g class="rise ${c.d(3.2)}">${c.text(40 + COUNT * 20 + 14, 114, '100%', { size: 24, weight: 700, fill: p.strong })}</g>`);
  c.add(`<g class="rise ${c.d(3.9)}">${c.text(40, 166, 'Everything up-to-date', { size: 28, weight: 700, fill: p.strong })}</g>`);
  return c;
};
