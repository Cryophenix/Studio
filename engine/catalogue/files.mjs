import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonFiles } from '../../tools/atomic.mjs';
import { Asset, Catalogue } from './asset.js';

const folderOf = (design) => join(design, 'catalogue');

export function readCatalogueFiles(design) {
  const folder = folderOf(design);
  const { read, unreadable } = readJsonFiles(folder, existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.json')) : []);
  return { notes: read, unreadable: unreadable.map(({ file, error }) => ({ file: `catalogue/${file}`, error })) };
}

const regionsFolder = (design) => join(design, 'regions');

export function regionsListing(design) {
  const folder = regionsFolder(design);
  if (!existsSync(folder)) return {};
  return Object.fromEntries(readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => [name.slice(0, -5), String(Math.round(statSync(join(folder, name)).mtimeMs))]));
}

export function catalogueAt(design) {
  const { notes, unreadable } = readCatalogueFiles(design);
  return new Catalogue(notes, unreadable, regionsListing(design));
}

export const assetFile = (design, id) => join(folderOf(design), `${id}.json`);

const LFS_POINTER = 'version https://git-lfs';

export function isLfsPointer(file) {
  const head = Buffer.alloc(LFS_POINTER.length), handle = openSync(file, 'r');
  try {
    readSync(handle, head, 0, head.length, 0);
  } finally {
    closeSync(handle);
  }
  return head.toString('utf8') === LFS_POINTER;
}

export function modelOf(paths, id) {
  const files = [...new Set([join(paths.content, 'assets', `${id}.glb`), join(paths.mainContent, 'assets', `${id}.glb`)])].filter(existsSync);
  return { file: files.find((file) => !isLfsPointer(file)) ?? null, pointer: files.length > 0 && files.every(isLfsPointer) };
}

export function assetAt(design, id) {
  const file = assetFile(design, id);
  if (!existsSync(file)) return null;
  try {
    return new Asset(id, JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    throw new Error(`catalogue/${id}.json does not read: ${error.message}`);
  }
}
