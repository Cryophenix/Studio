import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT } from '../config.mjs';
import { writeAtomic } from '../tools/atomic.mjs';
import { scenesOnDisk } from '../scene/disk.mjs';
import { isProp, levelOf, placedProp, placesOf } from '../scene/nodes.js';
import { drawnMeshes } from '../scene/places.js';
import { dataOnDisk, geometryOnDisk } from '../scene/places.mjs';
import { codeKindOf } from '../catalogue/source.mjs';
import { builtGeometry, effectsForPlace, seedOf, stampOf } from './geometry.mjs';
import { modelReader, placeEffectMeshes } from './nodes.mjs';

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
  const places = {}, modelOf = modelReader(PROJECT.content);
  if (PROJECT.places) {
    for (const { entries } of scenesOnDisk().values()) {
      for (const place of placesOf(entries)) {
        const effects = await effectsForPlace(place.path);
        if (!effects.length) continue;
        try {
          const own = drawnMeshes(await geometryOnDisk(place));
          const props = place.children.filter(isProp).map(placedProp).filter((prop) => !codeKindOf(prop.asset));
          const data = await dataOnDisk(place);
          const entry = { effects: {} };
          for (const effect of effects) {
            const meshes = placeEffectMeshes(effect, own, props, { modelOf });
            if (!meshes.length) continue;
            const file = placeEffectFile(effect.f.id, place.path), stamp = stampOf(effect, printOf(meshes, data)), kept = before[place.path]?.effects?.[effect.f.id];
            if (!force && kept?.stamp === stamp && existsSync(join(PROJECT.baked, file))) {
              entry.effects[effect.f.id] = kept;
              continue;
            }
            const built = await builtGeometry(effect, meshes, place.path, seedOf(place.path), data, levelOf(place) ?? 0);
            if (!built) continue;
            writeAtomic(join(PROJECT.baked, file), built.glb);
            entry.effects[effect.f.id] = { file, stamp, ...(built.attributes.length && { attributes: built.attributes }) };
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
