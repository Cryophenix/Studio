import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic } from '../../tools/atomic.mjs';
import { assetFile } from '../../engine/catalogue/files.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export const picturesManifest = (paths) => join(paths.pictures, 'pictures.json');
export const pictureFile = (paths, id) => (ID.test(id) && !id.includes('..') ? join(paths.pictures, `${id}.png`) : null);

function readManifest(paths) {
  try {
    const file = picturesManifest(paths);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  } catch {
    return {};
  }
}

export function pictureKey(paths, id) {
  const hash = createHash('sha1');
  const note = assetFile(paths.content, id);
  const record = existsSync(note) ? readFileSync(note, 'utf8') : null;
  hash.update(record ?? 'no catalogue file');
  const fromSource = record === null || /"status"\s*:\s*"code"/.test(record);
  if (fromSource && paths.props && existsSync(paths.props)) hash.update(`|source ${Math.round(statSync(paths.props).mtimeMs)}`);
  const composed = join(paths.content, 'composed', `${id}.json`);
  if (existsSync(composed)) hash.update(readFileSync(composed));
  const model = join(paths.content, 'assets', `${id}.glb`);
  if (existsSync(model)) {
    const { size, mtimeMs } = statSync(model);
    hash.update(`|${size}|${Math.round(mtimeMs)}`);
  }
  return hash.digest('hex').slice(0, 12);
}

export function picturesListing(paths) {
  return Object.fromEntries(Object.entries(readManifest(paths)).filter(([id]) => existsSync(pictureFile(paths, id) ?? '')).map(([id, key]) => [id, { key, current: key === pictureKey(paths, id) }]));
}

export function savePictures(paths, pictures) {
  mkdirSync(paths.pictures, { recursive: true });
  const made = readManifest(paths);
  for (const { id, png, key } of pictures) {
    writeFileSync(pictureFile(paths, id), png);
    made[id] = key;
  }
  writeJsonAtomic(picturesManifest(paths), Object.fromEntries(Object.entries(made).sort(([a], [b]) => a.localeCompare(b))));
}
