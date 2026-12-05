import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT } from '../config.mjs';
import { writeAtomic } from '../tools/atomic.mjs';
import { scenesOnDisk } from '../scene/disk.mjs';
import { placesOf } from '../scene/nodes.js';
import { drawnMeshes } from '../scene/places.js';
import { dataOnDisk, geometryOnDisk } from '../scene/places.mjs';
import { bakeGeometry, effectsForPlace, modelOfMeshes, seedOf, stampOf } from './geometry.mjs';

export const PLACES_LISTING = 'places.json';
export const placeEffectFile = (effect, path) => `place.${effect}.${path.replaceAll('/', '_')}.glb`;
const isPlaceEffectFile = (name) => /^place\.[^/]+\.glb$/.test(name);
function printOf(meshes, data) {
  const hash = createHash('sha1');
  const bytesOf = (key, value) => {
    if (!ArrayBuffer.isView(value)) return value;
    hash.update(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return `${value.constructor.name}:${value.length}`;
  };
  return hash.update(JSON.stringify([meshes, data], bytesOf)).digest('hex');
}

export async function bakePlaceEffects(log = console.log, { force = false } = {}) {
  const listing = join(PROJECT.baked, PLACES_LISTING), failures = [], grown = [];
  const before = existsSync(listing) ? JSON.parse(readFileSync(listing, 'utf8')).places ?? {} : {};
  const places = {};
  if (PROJECT.places) {
    for (const { entries } of scenesOnDisk().values()) {
      for (const place of placesOf(entries)) {
        const effects = await effectsForPlace(place.path);
        if (!effects.length) continue;
        try {
          const meshes = drawnMeshes(await geometryOnDisk(place));
          if (!meshes.length) continue;
          const data = await dataOnDisk(place), print = printOf(meshes, data), model = modelOfMeshes(place.path, meshes);
          const entry = { effects: {} };
          for (const effect of effects) {
            const file = placeEffectFile(effect.f.id, place.path), stamp = stampOf(effect, print), kept = before[place.path]?.effects?.[effect.f.id];
            if (!force && kept?.stamp === stamp && existsSync(join(PROJECT.baked, file))) {
              entry.effects[effect.f.id] = kept;
              continue;
            }
            const glb = await bakeGeometry(effect, model, place.path, seedOf(place.path), data);
            if (!glb) continue;
            writeAtomic(join(PROJECT.baked, file), glb);
            entry.effects[effect.f.id] = { file, stamp };
            grown.push(`${place.path} ${effect.f.id}`);
          }
          if (Object.keys(entry.effects).length) places[place.path] = entry;
        } catch (error) {
          failures.push(`place geometry effects of ${place.path}: ${error.message}`);
        }
      }
    }
  }
  const files = new Set(Object.values(places).flatMap((entry) => Object.values(entry.effects).map((one) => one.file)));
  if (existsSync(PROJECT.baked)) for (const name of readdirSync(PROJECT.baked)) if (isPlaceEffectFile(name) && !files.has(name)) rmSync(join(PROJECT.baked, name), { force: true });
  if (Object.keys(places).length || existsSync(listing)) writeAtomic(listing, JSON.stringify({ places }));
  if (grown.length) log(`place geometry effects: ${grown.join(', ')}`);
  return { failures, grown, said: grown.length ? `${grown.length} place geometry effects made` : '' };
}
