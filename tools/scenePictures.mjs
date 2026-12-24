import { fileURLToPath } from 'node:url';
import { PROJECT } from '../config.mjs';
import { flag, numberAs, readCommand } from './cli.mjs';
import { GAP, crop, encodePng, readPng } from './png.mjs';
import { LIVE, LIVE_HIDDEN_UI, placeQuery } from './sheets.mjs';
import { shoot } from './shoot.mjs';
import { ASPECT, asLookView, hashOf } from './views.mjs';
import { sceneOf } from '../engine/shared/cameras.js';
import { pictureCameras, placesListing, placesOnDisk, savePlacePictures } from '../pages/scenes/pictures.mjs';

const WIDTH = 320;
const COLUMNS = 4;
const PER_SHEET = 12;
const SCENE_LOAD_MS = 120000;
const PER_VIEW_MS = 45000;

const SCENE_PICTURES = {
  name: 'scene-pictures',
  usage: `usage: studio scene-pictures [<scene>...] [flags]
  <scene>  only these scenes (default: every place and camera that has no picture or has changed since)`,
  flags: [
    flag('--all', 'every place and camera again, made or not'),
    flag('--width <pixels>', 'pixels across', { default: String(WIDTH), as: numberAs('takes whole pixels, at least 96', (n) => Number.isInteger(n) && n >= 96) }),
  ],
  notes: 'writes <out>/pictures/places/<camera path>.png, the small pictures of the scenes page: each place from its first camera, each saved camera; places.json holds the state each was made from',
};

function wanted(options) {
  const { tree, keyOf } = placesOnDisk(PROJECT);
  const known = pictureCameras(tree), scenes = [...new Set(known.map(sceneOf))];
  const unknown = options.args.filter((scene) => !scenes.includes(scene));
  if (unknown.length) throw new Error(`no scene ${unknown.join(', ')}: ${scenes.join(', ') || 'none'}`);
  const made = placesListing(PROJECT).pictures;
  const asked = known.filter((camera) => !options.args.length || options.args.includes(sceneOf(camera)));
  return { cameras: options.all || options.args.length ? asked : asked.filter((camera) => !made[camera.path]?.current), keyOf };
}

async function shootSheetOf(scene, cameras, size, keyOf, n) {
  const reply = await shoot({
    root: PROJECT.root, path: LIVE, query: placeQuery(scene),
    views: cameras.map((camera) => ({ name: camera.path, hash: hashOf(asLookView(camera)) })),
    size, cell: size, columns: COLUMNS, labels: false,
    ready: 'drawnFrames', facts: 'shotFacts', hide: LIVE_HIDDEN_UI, sheet: `scene-pictures-${scene}-${n}`, timeoutMs: SCENE_LOAD_MS + PER_VIEW_MS * cameras.length,
  });
  if (reply.errors.length) return { pictures: [], missed: [], errors: reply.errors };
  const sheet = readPng(reply.sheet);
  return {
    pictures: cameras.map((camera, i) => ({ path: camera.path, key: keyOf(camera), png: encodePng(crop(sheet, (i % COLUMNS) * (size.width + GAP), Math.floor(i / COLUMNS) * (size.height + GAP), size.width, size.height)) })),
    missed: [],
    errors: [],
  };
}

async function shootSplitting(scene, cameras, size, keyOf, n) {
  const result = await shootSheetOf(scene, cameras, size, keyOf, n);
  if (!result.errors.length) return result;
  if (cameras.length === 1) return { pictures: [], missed: [`${cameras[0].path} (${result.errors[0].split('\n')[0].slice(0, 160)})`], errors: [] };
  const half = Math.ceil(cameras.length / 2);
  const [a, b] = [await shootSplitting(scene, cameras.slice(0, half), size, keyOf, n), await shootSplitting(scene, cameras.slice(half), size, keyOf, n)];
  return { pictures: [...a.pictures, ...b.pictures], missed: [...a.missed, ...b.missed], errors: [] };
}

export async function scenePictures(options, log = console.log) {
  const began = Date.now();
  const { cameras, keyOf } = wanted(options);
  if (!cameras.length) return log('scene-pictures: every place and camera has a picture that is up to date (--all makes them again)');
  const size = { width: options.width, height: Math.round(options.width * ASPECT) };
  log(`scene-pictures: ${cameras.length} to make`);
  let made = 0;
  const missed = [];
  for (const scene of [...new Set(cameras.map(sceneOf))]) {
    const own = cameras.filter((camera) => sceneOf(camera) === scene);
    for (let at = 0; at < own.length; at += PER_SHEET) {
      const result = await shootSplitting(scene, own.slice(at, at + PER_SHEET), size, keyOf, at / PER_SHEET + 1);
      const unnamed = savePlacePictures(PROJECT, result.pictures);
      made += result.pictures.length - unnamed.length;
      missed.push(...result.missed, ...unnamed);
      log(`  ${made} of ${cameras.length} made`);
    }
  }
  log(`scene-pictures: ${made} pictures (${((Date.now() - began) / 1000).toFixed(0)} s)${missed.length ? `; not made:\n  ${missed.join('\n  ')}` : ''}`);
  if (missed.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  scenePictures(readCommand(SCENE_PICTURES)).catch((error) => {
    console.error(`scene-pictures: ${error.message}`);
    process.exit(1);
  });
}
