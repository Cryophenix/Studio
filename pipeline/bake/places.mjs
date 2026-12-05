import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PROJECT, STUDIO } from '../../config.mjs';
import { writeAtomic } from '../../tools/atomic.mjs';
import { scenesOnDisk } from '../../engine/scene/disk.mjs';
import { isProp, levelOf, placedProp, placesOf } from '../../engine/scene/nodes.js';
import { drawnMeshes } from '../../engine/scene/places.js';
import { dataOnDisk, filesReadFor, geometryOnDisk } from '../../engine/scene/places.mjs';
import { codeKindOf } from '../../engine/catalogue/source.mjs';
import { modelOf } from '../../engine/catalogue/files.mjs';
import { assetIdOf } from '../../engine/catalogue/piece.js';
import { builtGeometry, effectsForPlace, seedOf, stampOf } from './geometry.mjs';
import { codeFiles, contentPrint, filesPrint, statPrint } from './inputs.mjs';
import { placeEffectMeshes, readersOf } from './nodes.mjs';
import { defaultJobs, runPool, serveJobs, threadsFor } from './pool.mjs';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const PLACES_ROLE = 'places';
const PLACES_A_WORKER = 2;

export const PLACES_LISTING = 'places.json';
export const placeEffectFile = (effect, path) => `place.${effect}.${path.replaceAll('/', '_')}.glb`;
const isPlaceEffectFile = (name) => /^place\.[^/]+\.glb$/.test(name);
const sha1 = (value) => createHash('sha1').update(JSON.stringify(value)).digest('hex');

const PLACE_CODE = [SELF, ...['pipeline/bake/nodes.mjs', 'engine/scene/places.js', 'engine/scene/nodes.js'].map((file) => join(STUDIO, file))];
const readsOf = (files) => Object.fromEntries(files.map((file) => [file, statPrint(resolve(PROJECT.root, file))]));

function propFiles(props, bakedModels) {
  return [...new Set(props.map((prop) => prop.asset))].sort().map((id) => {
    const { file } = modelOf({ content: PROJECT.content, mainContent: PROJECT.mainContent }, assetIdOf(id)), baked = bakedModels[id];
    return [id, file ? baked?.source?.print ?? contentPrint(file) : null, contentPrint(join(PROJECT.content, 'catalogue', `${assetIdOf(id)}.json`)), baked?.version ?? null];
  });
}

const placeAt = (() => {
  let found = null;
  return (path) => {
    found ??= new Map([...scenesOnDisk().values()].flatMap(({ entries }) => placesOf(entries).map((place) => [place.path, place])));
    return found.get(path);
  };
})();

let readerOf = null;

async function placeJob({ path, ids, props }) {
  const place = placeAt(path), effects = (await effectsForPlace(path)).filter((effect) => ids.includes(effect.f.id));
  const own = drawnMeshes(await geometryOnDisk(place)), data = await dataOnDisk(place), made = {};
  readerOf ??= readersOf(PROJECT.content);
  for (const effect of effects) {
    const meshes = placeEffectMeshes(effect, own, props, { readerOf });
    const built = meshes.length ? await builtGeometry(effect, meshes, path, seedOf(path), data, levelOf(place) ?? 0) : null;
    if (built) made[effect.f.id] = built;
  }
  return { made, inputs: readsOf(filesReadFor(place)) };
}

export async function bakePlaceEffects(log = console.log, { force = false, jobs = defaultJobs() } = {}) {
  const began = performance.now(), listing = join(PROJECT.baked, PLACES_LISTING), failures = [], grown = [];
  let computed = 0, keptCount = 0;
  const before = existsSync(listing) ? JSON.parse(readFileSync(listing, 'utf8')).places ?? {} : {};
  const modelsFile = join(PROJECT.baked, 'models.json'), bakedModels = existsSync(modelsFile) ? JSON.parse(readFileSync(modelsFile, 'utf8')).models ?? {} : {};
  const places = {}, planned = [], work = [], readNow = new Map();
  const reread = (inputs = {}) => Object.fromEntries(Object.entries(inputs).map(([file, read]) => {
    if (!readNow.has(file)) readNow.set(file, statPrint(resolve(PROJECT.root, file), read));
    return [file, readNow.get(file)];
  }));
  if (PROJECT.places) {
    const placesPrint = filesPrint([...codeFiles(PROJECT.places), ...PLACE_CODE]);
    for (const { entries } of scenesOnDisk().values()) {
      for (const place of placesOf(entries)) {
        const effects = await effectsForPlace(place.path);
        if (!effects.length) continue;
        const props = place.children.filter(isProp).map(placedProp).filter((prop) => !codeKindOf(prop.asset));
        const keyOf = (effect, inputs) => sha1([stampOf(effect, ''), placesPrint, place.written, levelOf(place), effect.props ? [effect.props, props, propFiles(props, bakedModels)] : null, Object.entries(inputs).map(([file, read]) => [file, read.print])]);
        const kept = {}, ids = [];
        for (const effect of effects) {
          const one = before[place.path]?.effects?.[effect.f.id], inputs = reread(one?.inputs);
          if (!force && one?.key && one.key === keyOf(effect, inputs) && (!one.file || existsSync(join(PROJECT.baked, one.file)))) kept[effect.f.id] = { ...one, inputs };
          else ids.push(effect.f.id);
        }
        planned.push({ place, effects, kept, keyOf, at: ids.length ? work.push({ path: place.path, ids, props }) - 1 : -1 });
      }
    }
  }
  const results = await runPool(SELF, PLACES_ROLE, work, threadsFor(work.length, jobs, PLACES_A_WORKER), placeJob);
  for (const { place, effects, kept, keyOf, at } of planned) {
    const result = at < 0 ? { made: {}, inputs: {} } : results[at];
    if (result.error) {
      failures.push(`place geometry effects of ${place.path}: ${result.error}`);
      continue;
    }
    const entry = { effects: {} };
    for (const effect of effects) {
      const id = effect.f.id, built = result.made[id];
      if (kept[id]) { entry.effects[id] = kept[id]; keptCount++; continue; }
      computed++;
      if (!built) { entry.effects[id] = { key: keyOf(effect, result.inputs), inputs: result.inputs }; continue; }
      const file = placeEffectFile(id, place.path);
      writeAtomic(join(PROJECT.baked, file), built.glb);
      entry.effects[id] = { file, key: keyOf(effect, result.inputs), inputs: result.inputs, ...(built.attributes.length && { attributes: built.attributes }) };
      grown.push(`${place.path} ${id}`);
    }
    if (Object.keys(entry.effects).length) places[place.path] = entry;
  }
  const files = new Set(Object.values(places).flatMap((entry) => Object.values(entry.effects).flatMap((one) => one.file ?? [])));
  if (existsSync(PROJECT.baked)) for (const name of readdirSync(PROJECT.baked)) if (isPlaceEffectFile(name) && !files.has(name)) rmSync(join(PROJECT.baked, name), { force: true });
  if (Object.keys(places).length || existsSync(listing)) writeAtomic(listing, JSON.stringify({ places }));
  if (computed || keptCount) log(`place geometry effects: ${computed} computed, ${grown.length} of them made geometry, ${keptCount} kept (${((performance.now() - began) / 1000).toFixed(1)} s)${grown.length ? `\n  ${grown.join(', ')}` : ''}`);
  return { failures, grown, said: grown.length ? `${grown.length} place geometry effects made` : '' };
}

serveJobs(PLACES_ROLE, placeJob);
