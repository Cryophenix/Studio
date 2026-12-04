import { createRequire } from 'node:module';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const require = createRequire(import.meta.url);
const { bodyMarkup, readIcons, readPages, readSettings } = require('./pages.js');

const here = dirname(fileURLToPath(import.meta.url));
const { values: args } = parseArgs({ options: { root: { type: 'string', default: '.' }, wiki: { type: 'string' }, out: { type: 'string' } } });
if (!args.wiki || !args.out) {
  console.error('usage: node preview.mjs --root <project> --wiki <wiki folder> --out <folder>');
  process.exit(1);
}
const root = resolve(args.root);
const FOLDER = args.wiki.replace(/[\\/]+$/, '');
const out = resolve(args.out);
const settings = readSettings(root, FOLDER);
const panel = settings.panel || {};

const THEMES = {
  dark: {
    '--vscode-foreground': '#cccccc', '--vscode-editor-background': '#1f1f1f', '--vscode-font-family': 'system-ui, "Segoe UI", sans-serif', '--vscode-font-size': '13px',
    '--vscode-editor-font-family': 'Consolas, "DejaVu Sans Mono", monospace', '--vscode-panel-border': '#2b2b2b', '--vscode-descriptionForeground': '#9d9d9d',
    '--vscode-textLink-foreground': '#4daafc', '--vscode-input-background': '#313131', '--vscode-input-foreground': '#cccccc', '--vscode-input-border': '#3c3c3c',
    '--vscode-button-background': '#0078d4', '--vscode-button-foreground': '#ffffff', '--vscode-button-hoverBackground': '#026ec1', '--vscode-badge-background': '#616161',
    '--vscode-badge-foreground': '#f8f8f8', '--vscode-textCodeBlock-background': '#2b2b2b', '--vscode-textBlockQuote-background': '#2b2b2b', '--vscode-textBlockQuote-border': '#616161',
    '--vscode-errorForeground': '#f85149', '--vscode-editorWarning-foreground': '#cca700', '--vscode-editorInfo-foreground': '#3794ff', '--vscode-testing-iconPassed': '#73c991',
    '--vscode-list-hoverBackground': '#2a2d2e', '--vscode-list-activeSelectionBackground': '#04395e', '--vscode-editorHoverWidget-background': '#202020', '--vscode-editorHoverWidget-border': '#454545',
  },
  light: {
    '--vscode-foreground': '#3b3b3b', '--vscode-editor-background': '#ffffff', '--vscode-font-family': 'system-ui, "Segoe UI", sans-serif', '--vscode-font-size': '13px',
    '--vscode-editor-font-family': 'Consolas, "DejaVu Sans Mono", monospace', '--vscode-panel-border': '#e5e5e5', '--vscode-descriptionForeground': '#717171',
    '--vscode-textLink-foreground': '#005fb8', '--vscode-input-background': '#ffffff', '--vscode-input-foreground': '#3b3b3b', '--vscode-input-border': '#cecece',
    '--vscode-button-background': '#005fb8', '--vscode-button-foreground': '#ffffff', '--vscode-button-hoverBackground': '#0258a8', '--vscode-badge-background': '#cccccc',
    '--vscode-badge-foreground': '#333333', '--vscode-textCodeBlock-background': '#f3f3f3', '--vscode-textBlockQuote-background': '#f7f7f7', '--vscode-textBlockQuote-border': '#cccccc',
    '--vscode-errorForeground': '#c72e0f', '--vscode-editorWarning-foreground': '#9a6700', '--vscode-editorInfo-foreground': '#0969da', '--vscode-testing-iconPassed': '#2e7d32',
    '--vscode-list-hoverBackground': '#f0f0f0', '--vscode-list-activeSelectionBackground': '#e8e8e8', '--vscode-editorHoverWidget-background': '#f8f8f8', '--vscode-editorHoverWidget-border': '#c8c8c8',
  },
};

const mainCheckout = root.includes('/.claude/worktrees/') ? root.slice(0, root.indexOf('/.claude/worktrees/')) : root;

function isPointer(file) {
  return statSync(file).size < 300 && readFileSync(file, 'utf8').startsWith('version https://git-lfs');
}

function pictureSource(relative) {
  for (const base of [root, mainCheckout]) {
    const file = join(base, relative);
    if (existsSync(file) && !isPointer(file)) return file;
  }
  return null;
}

const pages = readPages(root, FOLDER);

const wanted = new Set();
for (const page of pages) {
  for (const m of page.text.matchAll(/^picture:\s*(\S+)/gm)) wanted.add(m[1]);
  for (const m of page.text.matchAll(/^\s*(?:ref|from):\s*(\S+\.(?:png|webp|jpe?g))/gm)) wanted.add(m[1]);
  for (const m of page.text.matchAll(/^```make\s+image\s+(\S+)/gm)) wanted.add(m[1]);
  for (const m of page.text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) wanted.add(join(FOLDER, dirname(page.file), m[1]).replace(/\\/g, '/'));
}
Object.values(panel.fonts || {}).forEach((file) => wanted.add(file));
for (const folder of [...Object.values(panel.emblems || {}), panel.busts].filter(Boolean)) {
  const full = join(root, folder);
  if (existsSync(full)) readdirSync(full).forEach((name) => wanted.add(folder + '/' + name));
}
let copied = 0;
for (const relative of wanted) {
  const target = join(out, 'pictures', join('/', relative));
  const source = pictureSource(relative);
  if (!source) continue;
  mkdirSync(dirname(target), { recursive: true });
  if (!existsSync(target) || statSync(target).size !== statSync(source).size) {
    copyFileSync(source, target);
    copied++;
  }
}

const css = readFileSync(join(here, 'media', 'wiki.css'), 'utf8');
const script = readFileSync(join(here, 'media', 'wiki.js'), 'utf8');
const themes = Object.fromEntries(Object.entries(THEMES).map(([name, vars]) => [name, Object.entries(vars).map(([key, value]) => key + ':' + value).join(';')]));

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Wiki preview</title>
<style id="theme"></style>
<style>${css}</style>
</head>
${bodyMarkup('./pictures')}
<script>
(function () {
  const query = new URLSearchParams(location.search);
  const themes = ${JSON.stringify(themes)};
  document.getElementById('theme').textContent = ':root{' + themes[query.get('theme') === 'light' ? 'light' : 'dark'] + '}';
  const saved = { page: location.hash.slice(1) || null, mode: query.get('mode') === 'work' ? 'work' : 'read', drawers: {}, unfolded: {} };
  const clicks = (query.get('click') || '').split('|').filter(Boolean);
  window.acquireVsCodeApi = () => ({ getState: () => saved, setState() {}, postMessage(message) { if (message.type === 'ready') ready(); } });
  const pages = ${JSON.stringify(pages).replace(/</g, '\\u003c')};
  const icons = ${JSON.stringify(readIcons(root, settings)).replace(/</g, '\\u003c')};
  const base = { type: 'pages', pages, icons, settings: ${JSON.stringify(settings).replace(/</g, '\\u003c')}, folder: ${JSON.stringify(FOLDER)}, error: null, home: 'README.md' };
  function ready() {
    window.postMessage(base, '*');
    setTimeout(() => {
      window.addEventListener('hashchange', () => window.postMessage({ ...base, page: location.hash.slice(1) || 'README.md' }, '*'));
      clicks.forEach((selector) => { const node = document.querySelector(selector); if (node) node.click(); });
      const scroll = document.querySelector(query.get('scroll') || '#none');
      if (scroll) scroll.scrollIntoView({ block: 'end' });
      const hover = document.querySelector(query.get('hover') || '#none');
      if (hover) hover.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const frame = () => { window.drawnFrames = (window.drawnFrames || 0) + 1; requestAnimationFrame(frame); };
      setTimeout(() => requestAnimationFrame(frame), hover ? 500 : 0);
    }, 40);
  }
})();
</script>
<script>${script.replace(/<\/script/g, '<\\/script')}</script>
</html>
`;

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), html);
console.log('wrote ' + join(out, 'index.html') + ' (' + pages.length + ' pages, ' + copied + ' pictures copied)');
