import { fileURLToPath } from 'node:url';
import { PROJECT, studioUrl } from '../config.mjs';
import { flag, numberAs, readCommand } from './cli.mjs';
import { GAP, crop, encodePng, readPng } from './png.mjs';
import { shoot } from './shoot.mjs';
import { buildCatalogue } from '../engine/catalogue/index.js';
import { sceneNodesOnDisk } from '../engine/scene/disk.mjs';
import { catalogueAt } from '../engine/catalogue/files.mjs';
import { CODE_KINDS } from '../engine/catalogue/source.mjs';
import { pictureKey, picturesListing, savePictures } from '../pages/props/pictures.mjs';

const PAGE = `${studioUrl(PROJECT)}pages/props/`;
const SIZE = 96;
const COLUMNS = 10;
const PER_SHEET = PROJECT.worktree ? 12 : 40;
const PER_VIEW_MS = 20000;

const PROP_PICTURES = {
  name: 'prop-pictures',
  usage: `usage: studio prop-pictures [<id>...] [flags]
  <id>  only these assets (default: every asset of the props page that has no picture or has changed since)`,
  flags: [
    flag('--all', 'every asset again, made or not'),
    flag('--size <pixels>', 'pixels per side', { default: String(SIZE), as: numberAs('takes whole pixels, at least 32', (n) => Number.isInteger(n) && n >= 32) }),
  ],
  notes: 'writes <out>/pictures/<id>.png, the small pictures of the props page, and pictures.json, the state of each asset they were made from',
};

function pageIds() {
  return buildCatalogue(sceneNodesOnDisk(), catalogueAt(PROJECT.content), { kinds: CODE_KINDS }).map((asset) => asset.id);
}

function wanted(options) {
  const known = pageIds();
  if (options.args.length) {
    const unknown = options.args.filter((id) => !known.includes(id));
    if (unknown.length) throw new Error(`not on the props page: ${unknown.join(', ')}`);
    return options.args;
  }
  if (options.all) return known;
  const made = picturesListing(PROJECT);
  return known.filter((id) => !made[id]?.current);
}

async function shootSheetOf(ids, size, n) {
  const query = new URLSearchParams({ shot: '1', picture: '1', sheet: String(n) }).toString();
  const reply = await shoot({
    root: PROJECT.root, path: PAGE, query,
    views: ids.map((id) => ({ name: id, hash: encodeURIComponent(id) })),
    size: { width: size, height: size }, columns: COLUMNS, labels: false,
    ready: 'propsReady', facts: 'propsFacts', sheet: `prop-pictures-${n}`, timeoutMs: PER_VIEW_MS * ids.length,
  });
  if (reply.errors.length) return { pictures: [], missed: [], errors: reply.errors };
  const sheet = readPng(reply.sheet);
  const pictures = [], missed = [];
  ids.forEach((id, i) => {
    const facts = reply.views[i]?.facts;
    if (facts?.id !== id) return missed.push(`${id} (the page showed ${facts?.id ?? 'nothing'})`);
    const x = (i % COLUMNS) * (size + GAP), y = Math.floor(i / COLUMNS) * (size + GAP);
    pictures.push({ id, key: pictureKey(PROJECT, id), png: encodePng(crop(sheet, x, y, size, size)) });
  });
  return { pictures, missed, errors: [] };
}

async function shootSplitting(ids, size, n) {
  const result = await shootSheetOf(ids, size, n);
  if (!result.errors.length) return result;
  if (ids.length === 1) return { pictures: [], missed: [`${ids[0]} (${result.errors[0].split('\n')[0].slice(0, 160)})`], errors: [] };
  const half = Math.ceil(ids.length / 2);
  const [a, b] = [await shootSplitting(ids.slice(0, half), size, n), await shootSplitting(ids.slice(half), size, n)];
  return { pictures: [...a.pictures, ...b.pictures], missed: [...a.missed, ...b.missed], errors: [] };
}

export async function propPictures(options, log = console.log) {
  const began = Date.now();
  const ids = wanted(options);
  if (!ids.length) return log('prop-pictures: every asset has a picture that is up to date (--all makes them again)');
  log(`prop-pictures: ${ids.length} to make, ${PER_SHEET} per sheet`);
  let made = 0;
  const missed = [];
  for (let at = 0; at < ids.length; at += PER_SHEET) {
    const part = ids.slice(at, at + PER_SHEET);
    const result = await shootSplitting(part, options.size, at / PER_SHEET + 1);
    savePictures(PROJECT, result.pictures);
    made += result.pictures.length;
    missed.push(...result.missed);
    log(`  ${made} of ${ids.length} made`);
  }
  log(`prop-pictures: ${made} pictures in ${PROJECT.pictures} (${((Date.now() - began) / 1000).toFixed(0)} s)${missed.length ? `; not made:\n  ${missed.join('\n  ')}` : ''}`);
  if (missed.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  propPictures(readCommand(PROP_PICTURES)).catch((error) => {
    console.error(`prop-pictures: ${error.message}`);
    process.exit(1);
  });
}
