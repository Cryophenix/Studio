import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PROJECT, studioUrl } from '../config.mjs';
import { flag, readCommand } from './cli.mjs';
import { fileName, readJson } from './files.mjs';
import { writeAtomic } from './atomic.mjs';
import { propShot } from './propShot.mjs';
import { assetAt } from '../catalogue/files.mjs';

const DESIGN = PROJECT.content;
const SHOTS = PROJECT.shots;
const VIEWS = ['front', 'back', 'side'];
const SIZE = 448;
const PROPS_PAGE = `http://127.0.0.1:5173/${studioUrl(PROJECT)}props/`;

const BEFORE_AFTER = {
  name: 'before-after',
  usage: `usage: studio before-after <pass> --before <id>...            shoots each model as it stands now, once (never again over it)
       studio before-after <pass> --after <id> --note "<words>"  shoots it as it stands after the work, with what to tell the user
       studio before-after <pass>                                writes the page again
  <pass>  a name for one round of work on many models, such as recut`,
  flags: [
    flag('--before', 'the ids are shot as they stand before the work; an id already shot keeps its picture'),
    flag('--after', 'the id is shot as it stands after the work, over an earlier after picture'),
    flag('--note <words>', 'with --after: two or three plain sentences for the user: what was wrong, what changed, what is still wrong or lost'),
  ],
  notes: 'writes <out>/shots/before-after-<pass>.html: per model the concept, before and after from the front, the back and the side, and the note',
  check: (options) => {
    const [pass, ...ids] = options.args;
    if (!pass || fileName(pass, '') !== pass) throw new Error('give the pass first, in lower-case letters, digits and dashes');
    if (options.before && options.after) throw new Error('--before or --after, not both');
    if ((options.before || options.after) && !ids.length) throw new Error('give an asset id');
    if (options.after && ids.length > 1) throw new Error('--after takes one asset id, with its note');
    if (options.after && !options.note) throw new Error('--after needs a --note for the user');
    if (!options.before && !options.after && ids.length) throw new Error('say --before or --after');
    return { ...options, pass, ids };
  },
};

const group = (pass, when, id) => `${pass}-${when}-${id}`;
const sheetOf = (pass, when, id) => join(SHOTS, `${fileName(`props-${group(pass, when, id)}`, 'shot')}.png`);
const noteOf = (pass, id) => join(SHOTS, `${fileName(`props-${group(pass, 'note', id)}`, 'note')}.txt`);
const pageOf = (pass) => join(SHOTS, `before-after-${pass}.html`);
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const shot = (pass, when, id) => propShot({ args: [id], assets: [{ id }], views: VIEWS, size: SIZE, name: group(pass, when, id), model: true, compare: null, lods: false, profile: null }, () => {});

function materialsOf(id) {
  const file = join(DESIGN, 'regions', `${id}.json`);
  if (!existsSync(file)) return 'no parts: drawn with its own texture';
  const shares = new Map();
  for (const region of readJson(file).regions) shares.set(region.material, (shares.get(region.material) ?? 0) + region.share);
  return [...shares].sort((a, b) => b[1] - a[1]).map(([material, share]) => `${material} ${Math.round(share * 100)}%`).join(', ');
}

function passIds(pass) {
  const catalogue = join(DESIGN, 'catalogue');
  return readdirSync(catalogue).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).filter((id) => existsSync(sheetOf(pass, 'before', id)) || existsSync(sheetOf(pass, 'after', id)));
}

function block(pass, id) {
  const picture = (when) => {
    const file = sheetOf(pass, when, id);
    return existsSync(file) ? `<img loading="lazy" src="${esc(relative(SHOTS, file))}" alt="${id} ${when}">` : `<p class="none">no ${when} picture yet</p>`;
  };
  const note = existsSync(noteOf(pass, id)) ? readFileSync(noteOf(pass, id), 'utf8').trim() : '';
  return `<section id="${id}" class="${existsSync(sheetOf(pass, 'after', id)) ? 'done' : 'open'}">
<h2><a href="${PROPS_PAGE}?id=${id}&model=1" target="props">${id}</a> <small>${esc(assetAt(DESIGN, id)?.label ?? '')}</small></h2>
<p class="parts">${esc(materialsOf(id))}</p>
${note ? `<p class="note">${esc(note)}</p>` : ''}
<h3>Before</h3>${picture('before')}
<h3>After</h3>${picture('after')}
</section>`;
}

function page(pass) {
  const ids = passIds(pass), done = ids.filter((id) => existsSync(sheetOf(pass, 'after', id)));
  const html = `<!doctype html>
<meta charset="utf-8">
<title>${esc(pass)}: before and after</title>
<style>
body { margin: 0 auto; max-width: 1840px; padding: 16px; background: #181c24; color: #dfe4ec; font: 15px/1.45 system-ui, sans-serif; }
nav { position: sticky; top: 0; padding: 8px 0; background: #181c24; display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; }
nav a.open { opacity: 0.45; }
a { color: #9cc4ff; text-decoration: none; }
section { margin: 28px 0; padding-top: 12px; border-top: 1px solid #3a4252; scroll-margin-top: 90px; }
h2 { margin: 0; font-size: 18px; } h2 small { font-weight: normal; color: #9aa3b0; }
h3 { margin: 10px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #9aa3b0; }
img { display: block; max-width: 100%; }
.parts { margin: 2px 0; color: #9aa3b0; } .note { margin: 6px 0; max-width: 110ch; } .none { color: #e0a060; }
</style>
<h1>${esc(pass)}: ${done.length} of ${ids.length} models done</h1>
<p>Each model: the concept, then the model from the front, the back and the side, before and after. A click on a name opens it on the props page; N there sends a note.</p>
<nav>${ids.map((id) => `<a class="${done.includes(id) ? 'done' : 'open'}" href="#${id}">${id}</a>`).join('')}</nav>
${ids.map((id) => block(pass, id)).join('\n')}
`;
  writeAtomic(pageOf(pass), html);
  return `${relative(process.cwd(), pageOf(pass)).split('\\').join('/')}  (${done.length} of ${ids.length} done)`;
}

async function main(options) {
  const { pass, ids } = options;
  for (const id of ids) if (!assetAt(DESIGN, id)) throw new Error(`${id} is not in the catalogue`);
  if (options.before) {
    for (const id of ids) {
      if (existsSync(sheetOf(pass, 'before', id))) console.log(`${id}  already shot before the work, kept`);
      else console.log(`${id}  before: ${relative(process.cwd(), await shot(pass, 'before', id)).split('\\').join('/')}`);
    }
  }
  if (options.after) {
    const [id] = ids;
    if (!existsSync(sheetOf(pass, 'before', id))) throw new Error(`${id} has no before picture in the pass ${pass}: it cannot be shown beside its old self`);
    console.log(`${id}  after: ${relative(process.cwd(), await shot(pass, 'after', id)).split('\\').join('/')}`);
    writeAtomic(noteOf(pass, id), `${options.note.trim()}\n`);
  }
  console.log(`page ${page(pass)}`);
}

main(readCommand(BEFORE_AFTER)).catch((error) => {
  console.error(`before-after: ${error.message}`);
  process.exit(1);
});
