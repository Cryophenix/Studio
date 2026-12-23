import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { PROJECT } from '../../config.mjs';
import { writeAtomic } from '../../tools/atomic.mjs';
import { glbOf, modelBounds, placed, readModel, triangleCount } from '../export/glb.mjs';
import { assetAt } from '../../engine/catalogue/files.mjs';
import { onDisk, sceneIds, sceneText } from '../../engine/scene/disk.mjs';
import { codeKindOf } from '../../engine/catalogue/source.mjs';
import { modelOf } from '../../engine/catalogue/files.mjs';
import { assetIdOf } from '../../engine/catalogue/piece.js';
import { bakeGeometry, effectsForPlace, modelMeshes, modelOfMeshes, placeMeshes, runsOnAsset, seedOf } from './geometry.mjs';
import { dataOnDisk, geometryOnDisk } from '../../engine/scene/places.mjs';
import { drawnMeshes, layersOf } from '../../engine/scene/places.js';
import { SCENE_FORMAT, cleanPath, isProp, levelOf, nodeAt, openScene, placedProp, placesOf, sceneIdOf, subtree } from '../../engine/scene/nodes.js';

export const NODES = join(PROJECT.out, 'nodes');
const UP = new Vector3(0, 1, 0);
const DEG = Math.PI / 180;
const posix = (path) => path.split(sep).join('/');

function bakedFile(id) {
  const listing = join(PROJECT.baked, 'models.json');
  const entry = existsSync(listing) ? JSON.parse(readFileSync(listing, 'utf8')).models?.[id] : null;
  return entry?.file ? join(PROJECT.baked, entry.file) : null;
}

export function fittedModel(model, asset) {
  const { min, max } = modelBounds(model), factor = asset?.drawnScale(max[1] - min[1]) ?? 1;
  if (factor === 1) return model;
  const by = new Matrix4().makeScale(factor, factor, factor);
  return { ...model, parts: model.parts.map((part) => placed(part, by)) };
}

const BOX_FACES = [[[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]];

function boxModel(id, [length, depth, height]) {
  const positions = [], indices = [];
  for (const corners of BOX_FACES) {
    const base = positions.length / 3;
    for (const [a, b, c] of corners) positions.push((a - 0.5) * length, b * height, (c - 0.5) * depth);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { name: id, materials: [{ name: 'stand-in' }], parts: [{ source: id, material: 0, attributes: { POSITION: { values: Float32Array.from(positions), width: 3 } }, indices: Uint32Array.from(indices) }], extras: {} };
}

export function modelReader(content, { level = 'finest' } = {}) {
  const read = new Map();
  const coarsestOf = (id) => {
    const baked = level === 'coarsest' ? bakedFile(id) : null;
    return baked && existsSync(baked) ? baked : null;
  };
  return (id) => {
    if (!read.has(id)) {
      const { file, pointer } = modelOf({ content, mainContent: PROJECT.mainContent }, assetIdOf(id)), made = file || pointer ? null : bakedFile(id);
      const asset = assetAt(content, assetIdOf(id)), coarse = coarsestOf(id);
      try {
        if (level === 'boxes') read.set(id, asset?.box ? { model: boxModel(id, asset.box) } : { why: 'its record gives no size' });
        else if (coarse) read.set(id, { model: file ? fittedModel(readModel(coarse, { coarsest: true }), asset) : readModel(coarse, { coarsest: true }) });
        else read.set(id, file ? { model: fittedModel(readModel(file), asset) } : made ? { model: readModel(made) } : { why: pointer ? 'its model is a Git LFS pointer, not fetched' : 'no model file, nor a made piece or composed prop in the bake' });
      } catch (error) {
        read.set(id, { why: error.message.replace(/^\S+ /, '') });
      }
    }
    return read.get(id);
  };
}

const hashed = (value) => JSON.stringify(value, (key, inner) => (inner instanceof Uint8Array ? createHash('sha1').update(inner).digest('hex') : inner));

export function placedMatrix({ at: [x, y], level, turn, scale: [length, depth, height] }) {
  return new Matrix4().compose(new Vector3(x, level ?? 0, y), new Quaternion().setFromAxisAngle(UP, -turn * DEG), new Vector3(length, height, depth));
}

function joined(parts) {
  const names = Object.keys(parts[0].attributes);
  const attributes = Object.fromEntries(names.map((name) => {
    const { width } = parts[0].attributes[name], values = new Float32Array(parts.reduce((sum, part) => sum + part.attributes[name].values.length, 0));
    let at = 0;
    for (const part of parts) {
      values.set(part.attributes[name].values, at);
      at += part.attributes[name].values.length;
    }
    return [name, { values, width }];
  }));
  const indices = new Uint32Array(parts.reduce((sum, part) => sum + part.indices.length, 0));
  let at = 0, base = 0;
  for (const part of parts) {
    for (let i = 0; i < part.indices.length; i++) indices[at + i] = part.indices[i] + base;
    at += part.indices.length;
    base += part.attributes.POSITION.values.length / 3;
  }
  return { source: parts[0].source, material: parts[0].material, attributes, indices };
}

export function mergedModel(name, props, modelOf) {
  const materials = [], slots = new Map(), batches = new Map(), skipped = [];
  for (const prop of props) {
    const { model, why } = modelOf(prop.asset);
    if (!model) {
      skipped.push(`${prop.path} (${prop.asset}: ${why})`);
      continue;
    }
    const matrix = placedMatrix(prop);
    for (const part of model.parts) {
      const key = hashed(model.materials[part.material]);
      if (!slots.has(key)) slots.set(key, materials.push(model.materials[part.material]) - 1);
      const batch = `${slots.get(key)}|${Object.entries(part.attributes).map(([attribute, { width }]) => `${attribute}${width}`).sort().join(',')}`;
      if (!batches.has(batch)) batches.set(batch, []);
      batches.get(batch).push({ ...placed(part, matrix), material: slots.get(key) });
    }
  }
  return { model: { name, materials, parts: [...batches.values()].map(joined), extras: {} }, skipped };
}

export function openedNode(path) {
  const wanted = cleanPath(path), id = sceneIdOf(wanted);
  if (!sceneIds().includes(id)) throw new Error(`"${path}" is not a .glb file nor a node path starting with a scene: ${sceneIds().join(', ') || 'none'}`);
  const scene = onDisk(openScene(id));
  const top = onDisk(nodeAt(scene, wanted));
  if (!top) throw new Error(`no node "${wanted}" in the scene ${id}${scene.problems.length ? ` (${scene.problems[0]})` : ''}`);
  return { scene, top, entries: onDisk(subtree(scene, top)) };
}

export const nodeAssets = (path) => openedNode(path).entries.filter(isProp).map((entry) => placedProp(entry).asset).filter((asset) => !codeKindOf(asset));

export function withPlaceGeometry(model, meshes) {
  if (!meshes.length) return model;
  const own = modelOfMeshes(model.name, meshes.map((mesh) => ({ ...mesh, source: `${mesh.path}:${mesh.layer}` }))), base = model.materials.length;
  return { ...model, materials: [...model.materials, ...own.materials], parts: [...model.parts, ...own.parts.map((part) => ({ ...part, material: part.material + base }))] };
}

export function propMeshes(props, modelOf) {
  const meshes = [];
  for (const prop of props) {
    const { model } = modelOf(prop.asset);
    if (!model) continue;
    const matrix = placedMatrix(prop), given = { asset: prop.asset, path: prop.path };
    for (const part of model.parts) {
      const kept = Object.fromEntries(Object.entries(part.attributes).filter(([name]) => name !== 'NORMAL' && !name.startsWith('TEXCOORD') && name !== 'TANGENT'));
      const [{ normals: _, ...mesh }] = modelMeshes({ ...model, parts: [placed({ ...part, attributes: kept }, matrix)] }, { prop: given });
      meshes.push(Object.defineProperty(mesh, 'normals', { enumerable: true, get: () => (part.attributes.NORMAL ? placed({ ...part, attributes: { NORMAL: part.attributes.NORMAL } }, matrix).attributes.NORMAL.values : null) }));
    }
  }
  return meshes;
}

export const PROP_LEVELS = { true: 'finest', coarsest: 'coarsest', boxes: 'boxes' };

export function readersOf(content) {
  const readers = new Map();
  return (level) => readers.get(level) ?? readers.set(level, modelReader(content, { level })).get(level);
}

export function placeEffectMeshes({ f, props: level }, own, props, { content = PROJECT.content, readerOf, made = new Map() }) {
  const taken = level ? [...new Set(props.map(({ asset }) => asset))].filter((asset) => runsOnAsset(f, asset, assetAt(content, assetIdOf(asset))?.family)) : [], key = JSON.stringify([level, taken]);
  if (!made.has(key)) made.set(key, [...placeMeshes(own), ...(level ? propMeshes(props.filter(({ asset }) => !taken.includes(asset)), readerOf(PROP_LEVELS[level])) : [])]);
  return made.get(key);
}

export async function placeGeometryUnder(entries) {
  const found = [];
  for (const place of placesOf(entries)) for (const mesh of await geometryOnDisk(place)) found.push({ ...mesh, path: place.path });
  return found;
}

export async function nodeModel(path, content = PROJECT.content) {
  const { top, entries } = openedNode(path);
  const props = entries.filter(isProp).map(placedProp).filter((prop) => !codeKindOf(prop.asset));
  const { model, skipped } = mergedModel(top.path.split('/').join('_'), props, modelReader(content));
  const solid = (await placeGeometryUnder(entries)).filter((mesh) => mesh.solid);
  return { name: top.path, model: withPlaceGeometry(model, solid), ground: levelOf(top) ?? 0, props: props.length, placeMeshes: solid.length, skipped };
}

export async function bakeNodes(path, { content = PROJECT.content, out = NODES, log = console.log } = {}) {
  const { scene, top, entries } = openedNode(path), wanted = top.path;
  if (scene.problems.length) throw new Error(`the scene ${scene.id} has problems: ${scene.problems.join('; ')} (studio scene check)`);
  const readerOf = readersOf(content), modelOf = readerOf('finest');
  const treeFile = join(out, `${wanted}.tree.json`);
  const written = new Map(), effectsOf = new Map(), lines = [], skipped = [], built = [];
  for (const place of placesOf(entries)) {
    const placed = place.children.filter(isProp).map(placedProp), props = placed.filter((prop) => !codeKindOf(prop.asset));
    built.push(...placed.filter((prop) => codeKindOf(prop.asset)));
    const own = drawnMeshes(await geometryOnDisk(place)).map((mesh) => ({ ...mesh, path: place.path }));
    if (!props.length && !own.length) continue;
    const merged = mergedModel(place.path.split('/').join('_'), props, modelOf), left = merged.skipped, model = withPlaceGeometry(merged.model, own);
    skipped.push(...left);
    if (!model.parts.length) continue;
    const data = own.length ? await dataOnDisk(place) : {};
    const file = join(out, `${place.path}.glb`);
    mkdirSync(dirname(file), { recursive: true });
    const glb = await glbOf(model, { packed: true, generator: 'studio bake' });
    writeAtomic(file, glb);
    written.set(place.path, posix(relative(dirname(treeFile), file)));
    lines.push(`  ${place.path}: ${props.length - left.length} props, ${own.length ? `${own.length} meshes of its own (${layersOf(own).join(', ')}), ` : ''}${model.parts.length} draws (one per material), ${triangleCount(model)} triangles, ${Math.round(glb.length / 1024)} KB -> ${posix(relative(process.cwd(), file))}`);
    for (const effect of await effectsForPlace(place.path)) {
      const meshes = placeEffectMeshes(effect, own, props, { content, readerOf });
      if (!meshes.length) continue;
      const extra = await bakeGeometry(effect, meshes, place.path, seedOf(place.path), data, levelOf(place) ?? 0);
      if (!extra) continue;
      const effectFile = join(out, `${place.path}.${effect.f.id}.glb`);
      writeAtomic(effectFile, extra);
      effectsOf.set(place.path, { ...effectsOf.get(place.path), [effect.f.id]: posix(relative(dirname(treeFile), effectFile)) });
      lines.push(`    ${effect.f.id}: ${Math.round(extra.length / 1024)} KB -> ${posix(relative(process.cwd(), effectFile))}`);
    }
  }
  const nodes = entries.map((entry) => {
    const { file: _file, id: nodeId, name, kind, parent, ...kept } = entry.written;
    return { id: nodeId, ...(name !== undefined && { name }), kind, ...(entry !== top && { parent }), ...kept, ...(written.has(entry.path) && { glb: written.get(entry.path) }), ...(effectsOf.has(entry.path) && { effects: effectsOf.get(entry.path) }) };
  });
  mkdirSync(dirname(treeFile), { recursive: true });
  writeAtomic(treeFile, sceneText({ format: SCENE_FORMAT, nodes }));
  log(`bake ${wanted}: ${written.size} node GLBs and the tree file ${posix(relative(process.cwd(), treeFile))} (${nodes.length} nodes)`);
  for (const line of lines) log(line);
  if (skipped.length) log(`  left out of the GLBs: ${skipped.join(', ')}`);
  if (built.length) log(`  skipped ${built.length} props built in code by the prop source (${[...new Set(built.map((prop) => prop.asset))].join(', ')}): the tree file keeps their nodes, and the page or the game builds them`);
  return { treeFile, glbs: [...written.values()], skipped };
}
