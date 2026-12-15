// Local preview at GitHub's README width, in light and dark.
//   node preview.mjs            serves http://localhost:4173
//   node preview.mjs --out dir  writes a static copy (index.html + cards/) instead
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(ROOT, '..');
const README_WIDTH = 830;

const section = (readme, mode, base) =>
  readme
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<picture>[\s\S]*?<img src="([^"]+)"([^>]*)>\s*<\/picture>/g, (_, light, rest) =>
      `<img src="${(mode === 'dark' ? light.replace('-light.svg', '-dark.svg') : light).replace('profile/cards/', base)}"${rest}>`,
    );

export const previewHtml = (readme, base = 'profile/cards/') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Profile preview</title>
<meta name="claude:search" content="A preview of an animated GitHub profile README drawn entirely from contribution-style squares: a pixel-art header, git log, tech stack, stats, languages, contribution streak, project cards, links and footer. Switch between GitHub light and dark mode. Dark red on near-black, like a contribution graph. Also called a GitHub profile README preview.">
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#010409;color:#e6edf3;font:14px/1.5 system-ui,sans-serif}
  .bar{position:sticky;top:0;z-index:2;display:flex;gap:8px;align-items:center;justify-content:center;padding:10px;background:#161b22;border-bottom:1px solid #30363d}
  .bar span{color:#8b949e;margin-right:8px}
  .bar button{font:inherit;color:#e6edf3;background:#21262d;border:1px solid #30363d;border-radius:6px;padding:5px 14px;cursor:pointer}
  .bar button[aria-pressed=true]{background:#e1141a;border-color:#e1141a;color:#fff}
  .wrap{display:flex;flex-direction:column;align-items:center;gap:24px;padding:24px 12px 48px}
  .gh{width:${README_WIDTH + 64}px;max-width:100%;padding:32px;border-radius:6px;border:1px solid}
  .gh.light{background:#fff;border-color:#d0d7de}
  .gh.dark{background:#0d1117;border-color:#30363d}
  .gh p{margin:0 0 16px;font-size:0}
  .gh img{max-width:100%;height:auto;border-style:none;vertical-align:middle}
  .gh p[align=center]{text-align:center}
  .gh p > a, .gh p > img{margin:0 .2%}
  body[data-mode=light] .gh.dark,body[data-mode=dark] .gh.light{display:none}
  @media (max-width:520px){.gh{padding:14px}}
</style></head>
<body data-mode="dark">
<div class="bar"><span>README width ${README_WIDTH}px</span>
  <button data-m="light" aria-pressed="false">Light</button>
  <button data-m="dark" aria-pressed="true">Dark</button>
  <button data-m="both" aria-pressed="false">Both</button></div>
<div class="wrap">
  <div class="gh light">${section(readme, 'light', base)}</div>
  <div class="gh dark">${section(readme, 'dark', base)}</div>
</div>
<script>
  const set = (m) => { document.body.dataset.mode = m; document.querySelectorAll('.bar button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === m))); };
  document.querySelectorAll('.bar button').forEach((b) => b.addEventListener('click', () => set(b.dataset.m)));
  const q = new URLSearchParams(location.search).get('mode'); if (q) set(q);
</script></body></html>`;

const readme = await fs.readFile(path.join(REPO, 'README.md'), 'utf8');
const outIdx = process.argv.indexOf('--out');
if (outIdx > -1) {
  const out = path.resolve(process.argv[outIdx + 1]);
  await fs.mkdir(path.join(out, 'cards'), { recursive: true });
  for (const f of await fs.readdir(path.join(ROOT, 'cards'))) {
    if (f.endsWith('.svg')) await fs.copyFile(path.join(ROOT, 'cards', f), path.join(out, 'cards', f));
  }
  await fs.writeFile(path.join(out, 'index.html'), previewHtml(readme, 'cards/'));
  console.log(`Wrote static preview to ${out}`);
} else {
  const port = Number(process.env.PORT) || 4173;
  http
    .createServer(async (req, res) => {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(previewHtml(await fs.readFile(path.join(REPO, 'README.md'), 'utf8')));
      }
      const file = path.join(REPO, path.normalize(url.pathname));
      if (!file.startsWith(REPO) || !file.endsWith('.svg')) {
        res.writeHead(404);
        return res.end('Not found');
      }
      try {
        res.writeHead(200, { 'content-type': 'image/svg+xml' });
        res.end(await fs.readFile(file));
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    })
    .listen(port, () => console.log(`Preview: http://localhost:${port}`));
}
