import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROJECT, STUDIO } from '../config.mjs';
import { FEATURES, PROJECT_SOURCE } from '../render/features.js';
import { glbOf } from '../export/glb.mjs';
import { matches } from './lodrules.js';
import { codeFiles, filesPrint } from './inputs.mjs';
import { assetIdOf } from '../catalogue/piece.js';

const UP = [0, 1, 0];
const TABLE = join(PROJECT.content, 'geometry.json');
const TARGET_KEYS = ['assets', 'families', 'places'];
const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value);

export const geometryFile = (effect, name) => `fx.${effect}.${name.replaceAll('/', '_')}.glb`;
export const isGeometryFile = (name) => /^fx\.[^/]+\.glb$/.test(name);

const effectFile = (f) => (f.source === PROJECT_SOURCE ? resolve(PROJECT.root, f.file) : join(STUDIO, f.file)).replace(/\.json$/, '.js');
const valuesOf = (f) => Object.fromEntries(Object.entries(f.params).map(([name, spec]) => [name, spec.value]));

export function geometryTable() {
  if (!existsSync(TABLE)) return { table: {}, problems: [] };
  const table = JSON.parse(readFileSync(TABLE, 'utf8')), problems = [];
  if (!isPlain(table)) return { table: {}, problems: ['geometry.json: expected { "<geometry effect>": { "assets"?, "families"?, "places"? } }'] };
  for (const [id, target] of Object.entries(table)) {
    const f = FEATURES.find((one) => one.id === id);
    if (!f || f.family !== 'geometry' || !f.effect) problems.push(`geometry.json: ${id} is no geometry effect`);
    if (!isPlain(target) || Object.keys(target).some((key) => !TARGET_KEYS.includes(key))) problems.push(`geometry.json: ${id} takes ${TARGET_KEYS.join(', ')}, each a list of globs`);
  }
  return { table, problems };
}

const loaded = new Map();
async function effectsFor(match) {
  const { table } = geometryTable();
  const wanted = Object.entries(table).filter(([, target]) => match(target)).map(([id]) => FEATURES.find((f) => f.id === id)).filter(Boolean);
  return Promise.all(wanted.map(async (f) => {
    const file = effectFile(f);
    if (!loaded.has(file)) loaded.set(file, import(pathToFileURL(file).href).then((module) => module.default));
    return { f, file, code: await loaded.get(file), print: filesPrint(codeFiles(file)) };
  }));
}

export const effectsForAsset = (id, family) => effectsFor((target) => matches(assetIdOf(id), target.assets) || (family && matches(family, target.families)));
export const effectsForPlace = (path) => effectsFor((target) => matches(path, target.places));

const ownAttributes = (part) => Object.fromEntries(Object.entries(part.attributes).filter(([name]) => name.startsWith('_')).map(([name, { values, width }]) => [name.slice(1), { values, width }]));
const meshesOf = (model) => model.parts.map((part) => ({ positions: part.attributes.POSITION.values, normals: part.attributes.NORMAL?.values ?? null, indices: part.indices, material: model.materials[part.material]?.name ?? '', attributes: ownAttributes(part) }));
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const factorOf = (hex) => [1, 3, 5].map((at) => linear(parseInt(hex.slice(at, at + 2), 16) / 255));

export function modelOfMeshes(name, meshes) {
  const materials = meshes.map(({ name: own, material: { colour = '#ffffff', roughness = 0.8, metalness = 0 } }) => ({ name: own, pbrMetallicRoughness: { baseColorFactor: [...factorOf(colour), 1], roughnessFactor: roughness, metallicFactor: metalness } }));
  const parts = meshes.map(({ positions, normals, uvs, colours, attributes = {}, indices, source }, k) => ({
    source: source ?? name,
    material: k,
    attributes: {
      POSITION: { values: positions, width: 3 },
      ...(normals && { NORMAL: { values: normals, width: 3 } }),
      ...(uvs && { TEXCOORD_0: { values: uvs, width: 2 } }),
      ...(colours && { COLOR_0: { values: colours, width: 3 } }),
      ...Object.fromEntries(Object.entries(attributes).map(([own, values]) => [`_${own}`, values])),
    },
    indices,
  }));
  return { name, materials, parts, extras: {} };
}

export const seedOf = (name) => parseInt(createHash('sha1').update(name).digest('hex').slice(0, 8), 16);
export const stampOf =({ f, print }, version) => createHash('sha1').update(JSON.stringify([print, f.params, version])).digest('hex').slice(0, 16);

export async function bakeGeometry({ f, code }, model, name, seed = 1, data = {}) {
  const meshes = code.build({ meshes: meshesOf(model), up: UP, seed, name, data }, valuesOf(f));
  if (!Array.isArray(meshes)) throw new Error(`${f.id}: build must return a list of meshes`);
  if (!meshes.length) return null;
  return glbOf(modelOfMeshes(`${name} ${f.id}`, meshes), { generator: `studio geometry effect ${f.id}` });
}
