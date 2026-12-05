import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROJECT, inProject } from '../config.mjs';
import { boundsOf, placeBoxOf, placeDataOf, placeGeometryOf, trianglesOf } from './places.js';
import { scenesOnDisk } from './disk.mjs';
import { holds, padded, placesOf } from './nodes.js';
import { FEATURES } from '../render/features.js';

async function moduleOf(paths) {
  if (!paths.places) return {};
  try {
    return await import(pathToFileURL(paths.places).href);
  } catch (error) {
    throw new Error(`the places module ${inProject(paths, paths.places)} does not load in Node: ${error.message}`);
  }
}

const PLACES = await moduleOf(PROJECT);

export function readProjectFile(file, range) {
  if (!range) {
    const bytes = readFileSync(resolve(PROJECT.root, file));
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  const handle = openSync(resolve(PROJECT.root, file), 'r');
  try {
    const bytes = new Uint8Array(range.length), read = readSync(handle, bytes, 0, range.length, range.start);
    return bytes.subarray(0, read);
  } finally {
    closeSync(handle);
  }
}

const kept = { geometry: new Map(), data: new Map(), box: new Map() };
const filesRead = new Map();
const keptOnce = (store, entry, read) => {
  if (!store.has(entry.path)) store.set(entry.path, read());
  return store.get(entry.path);
};
const readerFor = (entry) => (file, range) => {
  if (!filesRead.has(entry.path)) filesRead.set(entry.path, new Set());
  filesRead.get(entry.path).add(file);
  return readProjectFile(file, range);
};

export const fileStamp = (file) => {
  const stat = statSync(file, { throwIfNoEntry: false });
  return stat ? `${stat.size}:${stat.mtimeMs}` : 'none';
};
export const geometryOnDisk = (entry) => keptOnce(kept.geometry, entry, () => placeGeometryOf(PLACES, entry, readerFor(entry)));
export const dataOnDisk = (entry) => keptOnce(kept.data, entry, () => placeDataOf(PLACES, entry, readerFor(entry)));
export const boxOnDisk = (entry) => keptOnce(kept.box, entry, () => placeBoxOf(PLACES, entry, readerFor(entry)));
export const filesReadFor = (entry) => Object.fromEntries([...(filesRead.get(entry.path) ?? [])].sort().map((file) => [file, fileStamp(resolve(PROJECT.root, file))]));

const reachOf = (module) => module.reach ?? 0;
const allowed = (place) => padded(place.written.box, (place.written.open ?? 0) + reachOf(PLACES));

export async function checkPlaceGeometry() {
  const problems = [], warnings = [], counts = { places: 0, meshes: 0, triangles: 0 };
  if (!PROJECT.places) return { problems, warnings, counts };
  if (!(Number.isFinite(reachOf(PLACES)) && reachOf(PLACES) >= 0)) problems.push('the places module: reach is the metres its own geometry may run past a place\'s box, 0 or more');
  for (const { entries } of scenesOnDisk().values()) {
    for (const place of placesOf(entries)) {
      try {
        if (PLACES.placeBox) {
          const box = await boxOnDisk(place);
          if (box && place.written.box && !holds(allowed(place), box)) warnings.push(`${place.path}: its own geometry runs outside its box`);
          await dataOnDisk(place);
          continue;
        }
        const meshes = await geometryOnDisk(place);
        await dataOnDisk(place);
        if (!meshes.length) continue;
        for (const feature of new Set(meshes.map((mesh) => mesh.feature).filter(Boolean))) if (!FEATURES.some((f) => f.id === feature)) problems.push(`${place.path}: a mesh names the feature ${feature}, which no feature note has`);
        Object.assign(counts, { places: counts.places + 1, meshes: counts.meshes + meshes.length, triangles: counts.triangles + trianglesOf(meshes) });
        const { min, max } = boundsOf(meshes), box = place.written.box;
        if (box && !holds(allowed(place), [min[0], min[2], max[0], max[2]])) warnings.push(`${place.path}: its own geometry runs outside its box`);
      } catch (error) {
        problems.push(error.message);
      }
    }
  }
  return { problems, warnings, counts };
}
