import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { describeSurface } from '../scene/surfacechain.js';
import { bakedUrl, catalogue, designFile } from '../catalogue/listing.js';
import { Model } from './model.js';
import { drawn } from '../render/switches.js';
import { dress } from './looks.js';
import { dressSlots } from './slots.js';
import { TEXTURE_SLOTS, sharingImages, shrink } from './textures.js';
import { isPiece, pieceMaterial, regionMaterial } from './regionLook.js';
import { regionLabels } from './regionWords.js';

const MESHOPT_WORKERS = 4;
const WORKER_PATIENCE_MS = 15000;

if (drawn('levels')) MeshoptDecoder.useWorkers(MESHOPT_WORKERS);
let workersFailed = false;

async function onMainThread(count, size, source, mode, filter) {
  await MeshoptDecoder.ready;
  const target = new Uint8Array(count * size);
  MeshoptDecoder.decodeGltfBuffer(target, count, size, source, mode, filter);
  return target;
}

function workersGaveUp(why) {
  if (!workersFailed) console.warn(`the unpacking workers ${why}; the lighter versions are unpacked on the page from now on`);
  workersFailed = true;
}

const unpacking = {
  supported: true,
  ready: MeshoptDecoder.ready,
  decodeGltfBuffer: MeshoptDecoder.decodeGltfBuffer,
  decodeGltfBufferAsync(count, size, source, mode, filter) {
    if (workersFailed) return onMainThread(count, size, source, mode, filter);
    return new Promise((resolve, reject) => {
      const instead = (why) => {
        clearTimeout(patience);
        workersGaveUp(why);
        onMainThread(count, size, source, mode, filter).then(resolve, reject);
      };
      const patience = setTimeout(() => instead(`did not answer within ${WORKER_PATIENCE_MS / 1000} s`), WORKER_PATIENCE_MS);
      MeshoptDecoder.decodeGltfBufferAsync(count, size, source, mode, filter).then((target) => {
        clearTimeout(patience);
        resolve(target);
      }, (error) => instead(`failed (${error?.message ?? error})`));
    });
  },
};

const deliveredLoader = new GLTFLoader();
const levelLoader = new GLTFLoader(sharingImages).setMeshoptDecoder(unpacking);
const loading = new Map();
export const modelFailures = [];

const modelUrl = (id, version = '') => `${designFile(`assets/${encodeURIComponent(id)}.glb`)}${version ? `?modified=${encodeURIComponent(version)}` : ''}`;
const lighterVersions = !drawn('levels') ? Promise.resolve({}) : fetch(bakedUrl('models.json')).then((r) => (r.ok ? r.json() : {})).then((listing) => listing.models ?? {}).catch(() => ({}));

const assetOf = async (id, given) => given ?? (await catalogue()).get(id);
const modelFacts = (asset) => ({ model: true, ...(asset?.gilt === false && { gilt: false }), ...(asset?.painted && { painted: true }), ...(asset?.living && { living: true }) });

async function grownParts(asset) {
  if (!asset?.model.crystals?.length || !drawn('crystals')) return [];
  const { crystalPart } = await import('../../made/crystals/part.js');
  return asset.model.crystals.map((crystal) => crystalPart(crystal));
}

async function regionsOf(asset) {
  if (!asset?.regions || asset.painted || !drawn('regions')) return null;
  const response = await fetch(`${designFile(`regions/${encodeURIComponent(asset.id)}.json`)}?v=${asset.regions}`);
  if (!response.ok) throw new Error(`regions/${asset.id}.json: HTTP ${response.status}`);
  return response.json();
}

function primitiveStarts(json) {
  const starts = new Map();
  let at = 0;
  json.meshes.forEach((mesh, m) => mesh.primitives.forEach((primitive, p) => {
    starts.set(`${m}/${p}`, at);
    at += json.accessors[primitive.indices].count / 3;
  }));
  return { starts, triangles: at };
}

async function drawByRegions(scene, parser, file) {
  const labels = regionLabels(file.triangles), { starts, triangles } = primitiveStarts(parser.json);
  if (triangles !== labels.length) throw new Error(`the regions were cut from a model of ${labels.length} triangles, this one has ${triangles}: studio regions <id> --again`);
  const materials = await Promise.all(file.regions.map((region) => regionMaterial(region)));
  scene.traverse((object) => {
    if (!object.isMesh) return;
    const { meshes, primitives = 0 } = parser.associations.get(object), start = starts.get(`${meshes}/${primitives}`), geometry = object.geometry;
    const index = geometry.index.array, count = index.length / 3, order = Array.from({ length: count }, (_, t) => t).sort((a, b) => labels[start + a] - labels[start + b]);
    const sorted = new index.constructor(index.length);
    order.forEach((t, i) => sorted.set(index.subarray(3 * t, 3 * t + 3), 3 * i));
    geometry.index.array.set(sorted);
    geometry.clearGroups();
    for (let i = 0; i < count;) {
      const region = labels[start + order[i]];
      let j = i;
      while (j < count && labels[start + order[j]] === region) j++;
      geometry.addGroup(3 * i, 3 * (j - i), region);
      i = j;
    }
    object.material = materials;
  });
}

async function delivered(id, given, version) {
  const asset = await assetOf(id, given);
  const [{ scene, parser }, regions] = await Promise.all([deliveredLoader.loadAsync(modelUrl(id, version)), regionsOf(asset)]);
  const piece = isPiece(parser.json);
  scene.updateMatrixWorld(true);
  if (regions) await drawByRegions(scene, parser, regions);
  else {
    dress(scene, asset);
    await dressSlots(scene, id, piece);
  }
  const parts = [], textures = new Set(), pieces = [];
  scene.traverse((object) => {
    if (!object.isMesh) return;
    for (const material of [object.material].flat()) {
      for (const slot of TEXTURE_SLOTS) if (material[slot]) textures.add(material[slot]);
      if (!material.userData.region) {
        describeSurface(material, modelFacts(asset));
        if (piece) pieces.push(pieceMaterial(material));
      }
    }
    parts.push({ geometry: object.geometry, levels: [object.geometry], material: object.material, matrix: object.matrixWorld.clone(), name: object.name });
  });
  await Promise.all(pieces);
  for (const texture of textures) shrink(texture);
  return new Model(id, asset, [...parts, ...(await grownParts(asset))]);
}

async function lighter(id, given, entry) {
  const [gltf, asset] = await Promise.all([levelLoader.loadAsync(bakedUrl(`${entry.file}?v=${entry.version}`)), assetOf(id, given)]);
  const { scene, parser } = gltf, piece = isPiece(parser.json);
  scene.updateMatrixWorld(true);
  dress(scene, asset);
  await dressSlots(scene, id, piece);
  const coarser = new Map(gltf.userData.levels.map((part) => [`${part.mesh}/${part.primitive}`, part.levels]));
  const objects = [];
  scene.traverse((object) => { if (object.isMesh && object.geometry.index?.count) objects.push(object); });
  const parts = await Promise.all(objects.map(async (object) => {
    const { meshes, primitives = 0 } = parser.associations.get(object);
    const more = await Promise.all((coarser.get(`${meshes}/${primitives}`) ?? []).map((index) => (index === null ? object : parser.getDependency('mesh', index))));
    if (object.material.userData.region && !asset?.painted && drawn('regions')) object.material = await regionMaterial(object.material.userData.region);
    else for (const material of [object.material].flat()) {
      describeSurface(material, modelFacts(asset));
      if (piece) await pieceMaterial(material);
    }
    return { geometry: object.geometry, levels: [object.geometry, ...more.map((mesh) => mesh.geometry)], material: object.material, matrix: object.matrixWorld.clone(), name: object.name };
  }));
  return new Model(id, asset, [...parts, ...(await grownParts(asset))], { errors: entry.errors, cards: entry.cards });
}

export const partNames = (part) => [...[part.material].flat().map((material) => material.name), part.name].filter(Boolean).map((name) => name.toLowerCase());
const named = (part, name) => partNames(part).includes(name.toLowerCase());

function recoloured(material, colour) {
  const copy = material.clone();
  copy.color?.set(colour);
  copy.userData = { ...material.userData };
  return copy;
}

async function variantModel(id, asset) {
  const { of, swap = {}, colour = {} } = asset.variant;
  const base = await loadModel(of, { from: 'delivered' });
  if (!base) throw new Error(`its variant is of ${of}, which does not load`);
  const parts = [];
  for (const part of base.parts) {
    const swapped = Object.entries(swap).find(([name]) => named(part, name));
    if (!swapped) {
      parts.push(part);
      continue;
    }
    const [other, otherPart] = swapped[1].split('/');
    const donor = await loadModel(other, { from: 'delivered' });
    const given = donor?.parts.filter((one) => named(one, otherPart ?? '')) ?? [];
    if (!given.length) throw new Error(`swap ${swapped[0]}: ${swapped[1]} names no part (${other} has ${donor?.parts.flatMap(partNames).join(', ') ?? 'no model'})`);
    parts.push(...given);
  }
  const tinted = parts.map((part) => {
    const wanted = Object.entries(colour).find(([name]) => named(part, name));
    return wanted ? { ...part, material: Array.isArray(part.material) ? part.material.map((one) => recoloured(one, wanted[1])) : recoloured(part.material, wanted[1]) } : part;
  });
  return new Model(id, asset, tinted);
}

async function fresh(id, options) {
  return (await unfitted(id, options))?.fitted() ?? null;
}

async function unfitted(id, { from, asset: given, version }) {
  const asset = await assetOf(id, given);
  if (asset?.variant) return variantModel(id, asset);
  const entry = from === 'delivered' ? null : (await lighterVersions)[id];
  if (from === 'levels') return entry ? lighter(id, asset, entry) : null;
  if (!entry) return delivered(id, asset, version);
  return lighter(id, asset, entry).catch((error) => {
    console.warn(`the levels of ${id} did not load from ${bakedUrl(entry.file)}; it is drawn as delivered`, error);
    return delivered(id, asset, version);
  });
}

export function loadModel(id, { from = 'best', asset = null, version = '' } = {}) {
  const key = `${from}|${id}|${version}|${asset ? JSON.stringify([asset.look, asset.gilt, asset.regions, asset.model.crystals, asset.scaleTo, asset.size]) : ''}`;
  if (!loading.has(key)) {
    loading.set(key, fresh(id, { from, asset, version }).catch((error) => {
      console.warn(`model ${id} did not load from ${modelUrl(id)}; nothing is drawn for it`, error);
      modelFailures.push(`${id}: ${error.message ?? error}`);
      return null;
    }));
  }
  return loading.get(key);
}
