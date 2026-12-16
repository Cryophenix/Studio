import { fileURLToPath } from 'node:url';
import { PROJECT, studioUrl } from '../config.mjs';
import { flag, numberAs, readCommand } from './cli.mjs';
import { GAP, crop, encodePng, readPng } from './png.mjs';
import { shoot } from './shoot.mjs';
import { everyModelFile, modelFiles, modelPictureKey, modelPicturesListing, saveModelPictures } from '../pages/models/pictures.mjs';

const PAGE = `${studioUrl(PROJECT)}pages/models/`;
const SIZE = 160;
const COLUMNS = 6;
const PER_SHEET = 12;
const PER_VIEW_MS = 30000;

const MODEL_PICTURES = {
  name: 'model-pictures',
  usage: `usage: studio model-pictures [<file.glb>...] [flags]
  <file.glb>  only these files, as paths from the project's root (default: every planned model, or every .glb of the content folder where no plan is named, that has no picture or has changed since)`,
  flags: [
    flag('--all', 'every file again, made or not'),
    flag('--size <pixels>', 'pixels per side', { default: String(SIZE), as: numberAs('takes whole pixels, at least 32', (n) => Number.isInteger(n) && n >= 32) }),
  ],
  notes: "writes <out>/pictures/models/<file>-<hash>.png, the small pictures of the Models page's file list, and models.json, the state of each file they were made from; a character is drawn standing",
};

function wanted(options) {
  if (options.args.length) {
    const known = everyModelFile(PROJECT);
    const unknown = options.args.filter((path) => !known.includes(path));
    if (unknown.length) throw new Error(`not a .glb of the content folder: ${unknown.join(', ')}`);
    return options.args;
  }
  const known = modelFiles(PROJECT);
  if (options.all) return known;
  const made = modelPicturesListing(PROJECT);
  return known.filter((path) => !made[path]?.current);
}

async function shootSheetOf(paths, size, n) {
  const reply = await shoot({
    root: PROJECT.root, path: PAGE, query: 'shot=1&picture=1',
    views: paths.map((path) => ({ name: path, hash: `open=${encodeURIComponent(path)}` })),
    size: { width: size, height: size }, columns: COLUMNS, labels: false,
    ready: 'modelsReady', facts: 'modelsFacts', sheet: `model-pictures-${n}`, timeoutMs: PER_VIEW_MS * paths.length,
  });
  if (reply.errors.length) return { pictures: [], missed: [], errors: reply.errors };
  const sheet = readPng(reply.sheet);
  const pictures = [], missed = [];
  paths.forEach((path, i) => {
    const facts = reply.views[i]?.facts;
    if (facts?.file !== path || facts.error) return missed.push(`${path} (${facts?.error ?? `the page showed ${facts?.file ?? 'nothing'}`})`);
    const x = (i % COLUMNS) * (size + GAP), y = Math.floor(i / COLUMNS) * (size + GAP);
    pictures.push({ path, key: modelPictureKey(PROJECT, path), png: encodePng(crop(sheet, x, y, size, size)) });
  });
  return { pictures, missed, errors: [] };
}

async function shootSplitting(paths, size, n) {
  const result = await shootSheetOf(paths, size, n);
  if (!result.errors.length) return result;
  if (paths.length === 1) return { pictures: [], missed: [`${paths[0]} (${result.errors[0].split('\n')[0].slice(0, 160)})`], errors: [] };
  const half = Math.ceil(paths.length / 2);
  const [a, b] = [await shootSplitting(paths.slice(0, half), size, n), await shootSplitting(paths.slice(half), size, n)];
  return { pictures: [...a.pictures, ...b.pictures], missed: [...a.missed, ...b.missed], errors: [] };
}

export async function modelPictures(options, log = console.log) {
  const began = Date.now();
  const paths = wanted(options);
  if (!paths.length) return log('model-pictures: every file has a picture that is up to date (--all makes them again)');
  log(`model-pictures: ${paths.length} to make, ${PER_SHEET} per sheet`);
  let made = 0;
  const missed = [];
  for (let at = 0; at < paths.length; at += PER_SHEET) {
    const result = await shootSplitting(paths.slice(at, at + PER_SHEET), options.size, at / PER_SHEET + 1);
    saveModelPictures(PROJECT, result.pictures);
    made += result.pictures.length;
    missed.push(...result.missed);
    log(`  ${made} of ${paths.length} made`);
  }
  log(`model-pictures: ${made} pictures in ${PROJECT.pictures}/models (${((Date.now() - began) / 1000).toFixed(0)} s)${missed.length ? `; not made:\n  ${missed.join('\n  ')}` : ''}`);
  if (missed.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  modelPictures(readCommand(MODEL_PICTURES)).catch((error) => {
    console.error(`model-pictures: ${error.message}`);
    process.exit(1);
  });
}
