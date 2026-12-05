const path = require('path');
const fs = require('fs');

const SETTINGS = 'wiki.json';

function markdownFiles(folder, prefix = '') {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return [];
    const relative = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) return markdownFiles(path.join(folder, entry.name), relative);
    return entry.name.toLowerCase().endsWith('.md') ? [relative] : [];
  });
}

function titleOf(file, text, index) {
  text = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  const heading = text.match(/^#\s+(.+)$/m);
  if (heading) return heading[1].trim();
  const name = path.posix.basename(file, '.md');
  return name === 'README' || name === path.posix.basename(index, '.md') ? path.posix.basename(path.posix.dirname(file)) || 'Home' : name.replace(/[-_]/g, ' ');
}

function readPages(root, folder) {
  const wiki = path.join(root, folder);
  const settings = readSettings(root, folder);
  return markdownFiles(wiki).map((file) => {
    const own = fs.readFileSync(path.join(wiki, file), 'utf8');
    const prompts = settings.make && path.join(root, settings.make, file);
    const text = (prompts && fs.existsSync(prompts) ? own.trimEnd() + '\n\n' + fs.readFileSync(prompts, 'utf8') : own).replace(/\r\n/g, '\n');
    const outs = [...text.matchAll(/^```make\s+\S+\s+(\S+)/gm)].map((m) => m[1]);
    const made = outs.filter((out) => fs.existsSync(path.join(root, out)));
    return { file, title: titleOf(file, text, settings.index || 'README.md'), text, made };
  });
}

function readSettings(root, folder) {
  const file = path.join(root, folder, SETTINGS);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

function readIcons(root, settings) {
  const icons = {};
  const folder = settings.icons && path.join(root, settings.icons);
  if (!folder || !fs.existsSync(folder)) return icons;
  for (const name of fs.readdirSync(folder)) {
    if (name.endsWith('.svg')) icons[name.slice(0, -4)] = fs.readFileSync(path.join(folder, name), 'utf8');
  }
  return icons;
}

function slug(words) {
  return words.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function bodyMarkup(pictures) {
  return `<body data-pictures="${pictures}">
<nav id="side">
<input id="search" type="search" placeholder="Search the wiki">
<div id="tree"></div>
<button id="new" title="Make a page in the folder of the page shown">New page</button>
</nav>
<main>
<header id="bar">
<button id="back" title="Back (Alt+Left)">Back</button>
<span id="where"></span>
<span id="modes" role="group" aria-label="Mode"><button id="mode-read" title="What is decided, clean">Read</button><button id="mode-work" title="Everything the pages hold">Work</button></span>
<button id="classes" title="Every class by people and tier" hidden>Classes</button>
<button id="document" title="Every page in order, as one document to read or print">Document</button>
<button id="edit" title="Open this page in the editor">Edit</button>
<button id="refresh" title="Read the pages again">Refresh</button>
</header>
<div id="error" hidden></div>
<article id="page"></article>
<section id="linked" hidden></section>
</main>`;
}

module.exports = { bodyMarkup, readIcons, readPages, readSettings, slug };
