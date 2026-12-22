import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { inProject } from '../../config.mjs';
import { writeJsonAtomic } from '../../tools/atomic.mjs';
import { plannedFiles, readPlan } from './plan.mjs';

const FOLDER = 'models';
const LOOK = 'studio-model-picture/1';

const hashed = (text) => createHash('sha1').update(text).digest('hex');
const folderOf = (paths) => join(paths.pictures, FOLDER);

export const modelsManifest = (paths) => join(folderOf(paths), 'models.json');
export const modelPictureFile = (paths, path) => join(folderOf(paths), `${basename(path).replace(/[^A-Za-z0-9_.-]/g, '_')}-${hashed(path).slice(0, 10)}.png`);
export const everyModelFile = (paths) => globSync('**/*.glb', { cwd: paths.content }).map((file) => inProject(paths, join(paths.content, file))).sort();

export function modelFiles(paths) {
  const plan = readPlan(paths);
  return plan ? plannedFiles(plan).filter((file) => existsSync(join(paths.root, file))) : everyModelFile(paths);
}

function readManifest(paths) {
  try {
    const file = modelsManifest(paths);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  } catch {
    return {};
  }
}

export function modelPictureKey(paths, path) {
  const file = join(paths.root, path);
  if (!existsSync(file)) return '';
  const { size, mtimeMs } = statSync(file);
  return hashed(`${LOOK}|${size}|${Math.round(mtimeMs)}`).slice(0, 12);
}

export function modelPicturesListing(paths) {
  return Object.fromEntries(Object.entries(readManifest(paths)).filter(([path]) => existsSync(modelPictureFile(paths, path))).map(([path, key]) => [path, { key, current: key === modelPictureKey(paths, path) }]));
}

export function saveModelPictures(paths, pictures) {
  mkdirSync(folderOf(paths), { recursive: true });
  const made = readManifest(paths);
  for (const { path, png, key } of pictures) {
    writeFileSync(modelPictureFile(paths, path), png);
    made[path] = key;
  }
  writeJsonAtomic(modelsManifest(paths), Object.fromEntries(Object.entries(made).sort(([a], [b]) => a.localeCompare(b))));
}
