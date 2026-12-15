// Data helpers: loading fetched numbers, sample data, streaks, language squares.
import fs from 'node:fs/promises';
import { rng } from './kit.mjs';

export const loadData = async (file) => {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
};

const levelOf = (count) => (count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : count <= 9 ? 3 : 4);
const isoDay = (d) => d.toISOString().slice(0, 10);

// Placeholder numbers, only used until real data has been fetched. Every card that shows them says so.
export const sampleData = () => {
  const rand = rng(20240501);
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay()); // back to Sunday
  const days = [];
  for (let d = new Date(start), i = 0; d <= end; d.setUTCDate(d.getUTCDate() + 1), i++) {
    days.push({ date: isoDay(d), weekday: d.getUTCDay(), count: 0, level: 0 });
  }
  days.forEach((day, i) => {
    const weekend = day.weekday === 0 || day.weekday === 6;
    let count = rand() < (weekend ? 0.3 : 0.62) ? 1 + Math.floor(rand() * rand() * 12) : 0;
    const fromEnd = days.length - 1 - i;
    if ((fromEnd >= 84 && fromEnd < 121) || fromEnd < 9) count = Math.max(count, 1 + Math.floor(rand() * 6));
    if (fromEnd === 10 || fromEnd === 83 || fromEnd === 121) count = 0;
    day.count = count;
    day.level = levelOf(count);
  });
  return {
    sample: true,
    login: 'sample',
    createdAt: null,
    totals: { commits: 842, pullRequests: 37, issues: 12, stars: 24, repos: 18, followers: 15 },
    calendar: { total: days.reduce((a, d) => a + d.count, 0), days },
    languages: [
      { name: 'TypeScript', size: 46000 },
      { name: 'JavaScript', size: 27000 },
      { name: 'Python', size: 12000 },
      { name: 'C', size: 8000 },
      { name: 'CSS', size: 4500 },
      { name: 'HTML', size: 2500 },
    ],
  };
};

export const computeStreaks = (days) => {
  const none = { length: 0, start: null, end: null };
  let run = { ...none };
  let longest = { ...none };
  for (const d of days) {
    if (d.count > 0) {
      run = run.length ? { ...run, length: run.length + 1, end: d.date } : { length: 1, start: d.date, end: d.date };
      if (run.length > longest.length) longest = { ...run };
    } else run = { ...none };
  }
  // Today may still be empty; the streak is alive if yesterday had work.
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  const current = { ...none };
  while (i >= 0 && days[i].count > 0) {
    current.length++;
    current.start = days[i].date;
    current.end ??= days[i].date;
    i--;
  }
  return { current, longest };
};

// Group days into columns of 7 (Sunday first). The first column may start mid-week.
export const toWeeks = (days) => {
  const weeks = [];
  for (const d of days) {
    if (!weeks.length || d.weekday === 0) weeks.push([]);
    weeks.at(-1).push(d);
  }
  return weeks;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthOf = (iso) => MONTHS[Number(iso.slice(5, 7)) - 1];
const shortDay = (iso) => `${monthOf(iso)} ${Number(iso.slice(8, 10))}`;
export const fmtRange = (s) => {
  if (!s.length) return 'no active streak';
  if (s.start === s.end) return `${shortDay(s.start)}, ${s.end.slice(0, 4)}`;
  const startYear = s.start.slice(0, 4);
  const endYear = s.end.slice(0, 4);
  return `${shortDay(s.start)}${startYear === endYear ? '' : `, ${startYear}`} - ${shortDay(s.end)}, ${endYear}`;
};

// Turn language sizes into 100 squares: the top `top` languages plus "Other".
export const allocateSquares = (languages, top = 4, total = 100) => {
  const sorted = [...languages].sort((a, b) => b.size - a.size);
  const shown = sorted.slice(0, top);
  const rest = sorted.slice(top).reduce((a, l) => a + l.size, 0);
  const items = shown.map((l) => ({ name: l.name, size: l.size }));
  if (rest > 0) items.push({ name: 'Other', size: rest, other: true });
  const sum = items.reduce((a, l) => a + l.size, 0) || 1;
  items.forEach((l) => {
    l.exact = (l.size / sum) * total;
    l.squares = Math.floor(l.exact);
  });
  let left = total - items.reduce((a, l) => a + l.squares, 0);
  [...items].sort((a, b) => b.exact - b.squares - (a.exact - a.squares)).forEach((l) => {
    if (left > 0) {
      l.squares++;
      left--;
    }
  });
  return items;
};

// Log scale so a handful of PRs still shows next to hundreds of commits: 1 to 10 blocks.
export const logBlocks = (value, max = 10) => Math.max(1, Math.min(max, Math.round((Math.log10(value + 1) / 4) * max)));
