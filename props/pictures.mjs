import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic } from '../tools/atomic.mjs';
import { assetFile } from '../catalogue/files.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export const picturesFolder = (design) => join(design, '..', 'studio', 'props', 'pictures');
export const picturesManifest = (design) => join(picturesFolder(design), 'pictures.json');
export const pictureFile = (design, id) => (ID.test(id) && !id.includes('..') ? join(picturesFolder(design), `${id}.png`) : null);

function readManifest(design) {
  try {
    const file = picturesManifest(design);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  } catch {
    return {};
  }
}

export function pictureKey(design, id) {
  const hash = createHash('sha1');
  const note = assetFile(design, id);
  hash.update(existsSync(note) ? readFileSync(note) : 'no catalogue file');
  const composed = join(design, 'composed', `${id}.json`);
  if (existsSync(composed)) hash.update(readFileSync(composed));
  const model = join(design, 'assets', `${id}.glb`);
  if (existsSync(model)) {
    const { size, mtimeMs } = statSync(model);
    hash.update(`|${size}|${Math.round(mtimeMs)}`);
  }
  return hash.digest('hex').slice(0, 12);
}

export function picturesListing(design) {
  return Object.fromEntries(Object.entries(readManifest(design)).filter(([id]) => existsSync(pictureFile(design, id) ?? '')).map(([id, key]) => [id, { key, current: key === pictureKey(design, id) }]));
}

export function savePictures(design, pictures) {
  mkdirSync(picturesFolder(design), { recursive: true });
  const made = readManifest(design);
  for (const { id, png, key } of pictures) {
    writeFileSync(pictureFile(design, id), png);
    made[id] = key;
  }
  writeJsonAtomic(picturesManifest(design), Object.fromEntries(Object.entries(made).sort(([a], [b]) => a.localeCompare(b))));
}
