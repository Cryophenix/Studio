import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PROJECT } from '../config.mjs';
import { writeAtomic } from '../tools/atomic.mjs';
import { scenesOnDisk } from '../scene/disk.mjs';
import { isProp, levelOf, placedProp, placesOf } from '../scene/nodes.js';
import { drawnMeshes } from '../scene/places.js';
import { dataOnDisk, fileStamp, filesReadFor, geometryOnDisk } from '../scene/places.mjs';
import { codeKindOf } from '../catalogue/source.mjs';
import { modelOf } from '../catalogue/files.mjs';
import { assetIdOf } from '../catalogue/piece.js';
import { builtGeometry, effectsForPlace, seedOf, stampOf } from './geometry.mjs';
import { codeFiles, filesPrint } from './inputs.mjs';
import { placeEffectMeshes, readersOf } from './nodes.mjs';

export const PLACES_LISTING = 'places.json';
export const placeEffectFile = (effect, path) => `place.${effect}.${path.replaceAll('/', '_')}.glb`;
const isPlaceEffectFile = (name) => /^place\.[^/]+\.glb$/.test(name);
const sha1 = (value) => createHash('sha1').update(JSON.stringify(value)).digest('hex');

function propFiles(props, bakedModels) {
  return [...new Set(props.map((prop) => prop.asset))].sort().map((id) => {
    const { file } = modelOf({ content: PROJECT.content, mainContent: PROJECT.mainContent }, assetIdOf(id));
    return [id, file ? fileStamp(file) : null, fileStamp(join(PROJECT.content, 'catalogue', `${assetIdOf(id)}.json`)), bakedModels[id]?.version ?? null];
  });
}

export async function bakePlaceEffects(log = console.log, { force = false } = {}) {
  const listing = join(PROJECT.baked, PLACES_LISTING), failures = [], grown = [];
  const before = existsSync(listing) ? JSON.parse(readFileSync(listing, 'utf8')).places ?? {} : {};
  const modelsFile = join(PROJECT.baked, 'models.json'), bakedModels = existsSync(modelsFile) ? JSON.parse(readFileSync(modelsFile, 'utf8')).models ?? {} : {};
  const places = {}, readerOf = readersOf(PROJECT.content);
  if (PROJECT.places) {
    const placesPrint = filesPrint(codeFiles(PROJECT.places));
    for (const { entries } of scenesOnDisk().values()) {
      for (const place of placesOf(entries)) {
        const effects = await effectsForPlace(place.path);
        if (!effects.length) continue;
        try {
          const props = place.children.filter(isProp).map(placedProp).filter((prop) => !codeKindOf(prop.asset));
          const keyOf = (effect, inputs) => sha1([stampOf(effect, ''), placesPrint, place.written, levelOf(place), effect.f.props ? [props, propFiles(props, bakedModels)] : null, Object.entries(inputs).map(([file]) => [file, fileStamp(resolve(PROJECT.root, file))])]);
          const entry = { effects: {} };
          let read = null;
          for (const effect of effects) {
            const file = placeEffectFile(effect.f.id, place.path), kept = before[place.path]?.effects?.[effect.f.id];
            if (!force && kept?.key && kept.key === keyOf(effect, kept.inputs ?? {}) && existsSync(join(PROJECT.baked, file))) {
              entry.effects[effect.f.id] = kept;
              continue;
            }
            read ??= { own: drawnMeshes(await geometryOnDisk(place)), data: await dataOnDisk(place) };
            const meshes = placeEffectMeshes(effect, read.own, props, { readerOf });
            if (!meshes.length) continue;
            const inputs = filesReadFor(place), key = keyOf(effect, inputs);
            const built = await builtGeometry(effect, meshes, place.path, seedOf(place.path), read.data, levelOf(place) ?? 0);
            if (!built) continue;
            writeAtomic(join(PROJECT.baked, file), built.glb);
            entry.effects[effect.f.id] = { file, key, inputs, ...(built.attributes.length && { attributes: built.attributes }) };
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
