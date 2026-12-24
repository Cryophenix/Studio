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
import { builtGeometry, makersForPlace, stampOf } from './geometry.mjs';
import { codeFiles, contentPrint, filesPrint, statPrint } from './inputs.mjs';
import { givenMeshes, readersOf } from './nodes.mjs';
import { defaultJobs, runPool, serveJobs, threadsFor } from './pool.mjs';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const PLACES_ROLE = 'places';
const PLACES_A_WORKER = 2;

const PLACES_LISTING = 'places.json';
const madeFile = (id, path) => `place.${id}.${path.replaceAll('/', '_')}.glb`;
const isMadeFile = (name) => /^place\.[^/]+\.glb$/.test(name);
const sha1 = (value) => createHash('sha1').update(JSON.stringify(value)).digest('hex');

const PLACE_CODE = [SELF, ...['pipeline/bake/nodes.mjs', 'engine/scene/places.js', 'engine/scene/nodes.js'].map((file) => join(STUDIO, file))];
const printed = new Map();
const readsOf = (files) => Object.fromEntries(files.map((file) => {
  printed.set(file, statPrint(resolve(PROJECT.root, file), printed.get(file)));
  return [file, printed.get(file)];
}));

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

const sizeOf = (entry) => entry.children.reduce((sum, child) => sum + sizeOf(child), 1);

let readerOf = null;

function shapePrint(meshes, data) {
  const hash = createHash('sha1').update(JSON.stringify(data));
  const add = (name, values) => values && hash.update(name).update(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
  for (const { positions, normals, indices, name, layer, colours, attributes = {} } of meshes) {
    hash.update(`${name} ${layer}`);
    for (const [key, values] of Object.entries({ positions, normals, indices, colours })) add(key, values);
    for (const [key, { values }] of Object.entries(attributes)) add(key, values);
  }
  return hash.digest('hex');
}

async function placeJob({ path, ids, props, shapes }) {
  const place = placeAt(path);
  const own = drawnMeshes(await geometryOnDisk(place)), data = await dataOnDisk(place), shape = shapePrint(own, data), same = ids.filter((id) => shapes[id] === shape), made = {}, handed = new Map();
  const makers = (await makersForPlace(path)).filter(({ id }) => ids.includes(id) && !same.includes(id));
  readerOf ??= readersOf(PROJECT.content);
  for (const maker of makers) {
    const meshes = givenMeshes(maker, own, props, { readerOf, made: handed });
    const built = meshes.length ? await builtGeometry(maker, meshes, path, { data, level: levelOf(place) ?? 0 }) : null;
    if (built) made[maker.id] = built;
  }
  return { made, same, shape, inputs: readsOf(filesReadFor(place)) };
}

async function placeJobs(places) {
  const done = [];
  for (const place of places) done.push(await placeJob(place).catch((error) => ({ error: error.message })));
  return done;
}

export async function bakePlaceGeometry(log = console.log, { force = false, jobs = defaultJobs() } = {}) {
  const began = performance.now(), listing = join(PROJECT.baked, PLACES_LISTING), failures = [], grown = [];
  let computed = 0, keptCount = 0;
  const before = existsSync(listing) ? JSON.parse(readFileSync(listing, 'utf8')).places ?? {} : {};
  const modelsFile = join(PROJECT.baked, 'models.json'), bakedModels = existsSync(modelsFile) ? JSON.parse(readFileSync(modelsFile, 'utf8')).models ?? {} : {};
  const places = {}, planned = [], work = new Map(), readNow = new Map();
  const reread = (inputs = {}) => Object.fromEntries(Object.entries(inputs).map(([file, read]) => {
    if (!readNow.has(file)) readNow.set(file, statPrint(resolve(PROJECT.root, file), read));
    return [file, readNow.get(file)];
  }));
  if (PROJECT.places) {
    const placesPrint = filesPrint([...codeFiles(PROJECT.places), ...PLACE_CODE]);
    for (const { entries } of scenesOnDisk().values()) {
      for (const place of placesOf(entries)) {
        const makers = await makersForPlace(place.path);
        if (!makers.length) continue;
        const props = place.children.filter(isProp).map(placedProp).filter((prop) => !codeKindOf(prop.asset));
        const bases = new Map(makers.map((maker) => [maker.id, sha1([stampOf(maker), placesPrint, place.written, levelOf(place), maker.props ? [maker.props, props, propFiles(props, bakedModels)] : null])]));
        const keyOf = (id, inputs) => sha1([bases.get(id), Object.entries(inputs).map(([file, read]) => [file, read.print])]);
        const kept = {}, ids = [], shapes = {};
        for (const { id } of makers) {
          const one = before[place.path]?.effects?.[id], inputs = reread(one?.inputs), held = !force && one?.key && (!one.file || existsSync(join(PROJECT.baked, one.file)));
          if (held && one.key === keyOf(id, inputs)) kept[id] = { ...one, inputs };
          else ids.push(id);
          if (held && one.base === bases.get(id)) shapes[id] = one.shape;
        }
        planned.push({ place, makers, kept, bases, keyOf });
        if (!ids.length) continue;
        const likelySame = ids.every((id) => shapes[id]), group = likelySame ? Object.keys(before[place.path].effects[ids[0]].inputs).join() : place.path;
        if (!work.has(group)) work.set(group, []);
        work.get(group).push({ path: place.path, ids, props, shapes, size: sizeOf(place) });
      }
    }
  }
  const heavy = (group) => Math.max(...group.map(({ size }) => size)), groups = [...work.values()].sort((a, b) => heavy(b) - heavy(a)), results = new Map((await runPool(SELF, PLACES_ROLE, groups, threadsFor(groups.length, jobs, PLACES_A_WORKER), placeJobs)).flatMap((result, k) => groups[k].map(({ path }, i) => [path, result.error ? result : result[i]])));
  for (const { place, makers, kept, bases, keyOf } of planned) {
    const result = results.get(place.path) ?? { made: {}, same: [], inputs: {} };
    if (result.error) {
      failures.push(`geometry made for ${place.path}: ${result.error}`);
      continue;
    }
    const entry = { effects: {} };
    for (const { id } of makers) {
      const built = result.made[id];
      if (kept[id]) { entry.effects[id] = kept[id]; keptCount++; continue; }
      const print = { key: keyOf(id, result.inputs), base: bases.get(id), shape: result.shape, inputs: result.inputs };
      if (result.same.includes(id)) { entry.effects[id] = { ...before[place.path].effects[id], ...print }; keptCount++; continue; }
      computed++;
      if (!built) { entry.effects[id] = print; continue; }
      const file = madeFile(id, place.path);
      writeAtomic(join(PROJECT.baked, file), built);
      entry.effects[id] = { file, ...print };
      grown.push(`${place.path} ${id}`);
    }
    if (Object.keys(entry.effects).length) places[place.path] = entry;
  }
  const files = new Set(Object.values(places).flatMap((entry) => Object.values(entry.effects).flatMap((one) => one.file ?? [])));
  if (existsSync(PROJECT.baked)) for (const name of readdirSync(PROJECT.baked)) if (isMadeFile(name) && !files.has(name)) rmSync(join(PROJECT.baked, name), { force: true });
  if (Object.keys(places).length || existsSync(listing)) writeAtomic(listing, JSON.stringify({ places }));
  if (computed || keptCount) log(`geometry made for places: ${computed} computed, ${grown.length} of them made geometry, ${keptCount} kept (${((performance.now() - began) / 1000).toFixed(1)} s)${grown.length ? `\n  ${grown.join(', ')}` : ''}`);
  return { failures, grown, said: grown.length ? `${grown.length} geometries made for places` : '' };
}

serveJobs(PLACES_ROLE, placeJobs);
