// Brand logos from simple-icons, with simple line icons for anything it does not have.
import * as simple from 'simple-icons';

const bySlug = new Map(
  Object.values(simple)
    .filter((i) => i && i.slug && i.path)
    .map((i) => [i.slug, i]),
);

const LINE = {
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 7.5 12 13.5l8.5-6"/>',
  linkedin:
    '<rect x="3" y="3" width="18" height="18" rx="3.5"/><path d="M8 10.5V17M8 7.2v.1M12 17v-6.5M12 13.5c0-2 1.4-3 3-3s3 1 3 3V17"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.3 6.7v.1"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5.5l-3 13"/>',
};
const PREFER_LINE = new Set(['mail']);

export const hasIcon = (key) => PREFER_LINE.has(key) || bySlug.has(key) || key in LINE;

// Returns SVG markup for icon `key` inside a size x size box at (x, y).
export const iconMarkup = (key, { x, y, size, color }) => {
  const s = size / 24;
  const line = (inner) =>
    `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
  if (PREFER_LINE.has(key)) return line(LINE[key]);
  const brand = bySlug.get(key);
  if (brand) return `<path transform="translate(${x} ${y}) scale(${s})" fill="${color}" d="${brand.path}"/>`;
  return line(LINE[key] ?? LINE.code);
};
