import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PROJECT, STUDIO } from '../../config.mjs';
import { FEATURES, PROJECT_SOURCE } from '../../engine/render/features.js';
import { glbOf } from '../export/glb.mjs';
import { matches } from './lodrules.js';
import { codePrint, filesPrint } from './inputs.mjs';
import { assetIdOf } from '../../engine/catalogue/piece.js';

const UP = [0, 1, 0];
const TABLE = join(PROJECT.content, 'geometry.json');
const TARGET_KEYS = ['assets', 'families', 'places'];
const PLACE_KEYS = ['glob', 'props'];
const PROPS_CHOICES = [true, 'coarsest', 'boxes', false];
const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value);

export const geometryFile = (effect, name) => `fx.${effect}.${name.replaceAll('/', '_')}.glb`;
export const isGeometryFile = (name) => /^fx\.[^/]+\.glb$/.test(name);

const effectFile = (f) => (f.codeSource === PROJECT_SOURCE ? resolve(PROJECT.root, f.codeFile) : join(STUDIO, f.codeFile));
const valuesOf = (f) => Object.fromEntries(Object.entries(f.params).map(([name, spec]) => [name, spec.value]));

export function geometryTable() {
  if (!existsSync(TABLE)) return { table: {}, problems: [] };
  const table = JSON.parse(readFileSync(TABLE, 'utf8')), problems = [];
  if (!isPlain(table)) return { table: {}, problems: ['geometry.json: expected { "<geometry effect>": { "assets"?, "families"?, "places"? } }'] };
  for (const [id, target] of Object.entries(table)) {
    const f = FEATURES.find((one) => one.id === id);
    if (!f || f.family !== 'geometry' || !f.effect) problems.push(`geometry.json: ${id} is no geometry effect`);
    if (!isPlain(target) || Object.keys(target).some((key) => !TARGET_KEYS.includes(key))) problems.push(`geometry.json: ${id} takes ${TARGET_KEYS.join(', ')}, each a list of globs`);
    for (const one of isPlain(target) ? [target.places ?? []].flat() : []) {
      if (typeof one === 'string') continue;
      if (!isPlain(one) || typeof one.glob !== 'string' || Object.keys(one).some((key) => !PLACE_KEYS.includes(key)) || !PROPS_CHOICES.includes(one.props)) problems.push(`geometry.json: ${id} places takes globs or { "glob", "props": ${PROPS_CHOICES.map((choice) => JSON.stringify(choice)).join(', ')} }, not ${JSON.stringify(one)}`);
    }
  }
  return { table, problems };
}

const loaded = new Map();
async function effectsFor(match) {
  const { table } = geometryTable();
  const wanted = Object.entries(table).flatMap(([id, target]) => {
    const f = FEATURES.find((one) => one.id === id), taken = f && match(target);
    return taken ? [{ f, props: taken === true ? f.props ?? false : taken.props }] : [];
  });
  return Promise.all(wanted.map(async ({ f, props }) => {
    const file = effectFile(f);
    if (!loaded.has(file)) loaded.set(file, import(pathToFileURL(file).href).then((module) => module.default));
    return { f, props, file, code: await loaded.get(file), print: codePrint(file) };
  }));
}

const takesAsset = (target, id, family) => matches(assetIdOf(id), target.assets) || Boolean(family && matches(family, target.families));
const takesPlace = (target, path) => [target.places ?? []].flat().find((one) => matches(path, typeof one === 'string' ? one : one.glob)) ?? false;
const placeTaken = (target, path) => {
  const one = takesPlace(target, path);
  return typeof one === 'string' || !one ? Boolean(one) : one;
};
export const effectsForAsset = (id, family) => effectsFor((target) => takesAsset(target, id, family));
export const effectsForPlace = (path) => effectsFor((target) => placeTaken(target, path));
export const runsOnAsset = (f, id, family) => Boolean(geometryTable().table[f.id] && takesAsset(geometryTable().table[f.id], id, family));

const ownAttributes = (part) => Object.fromEntries(Object.entries(part.attributes).filter(([name]) => name.startsWith('_')).map(([name, { values, width }]) => [name.slice(1), { values, width }]));

function coloursOf(colour) {
  if (!colour) return null;
  if (colour.width === 3) return colour.values;
  const points = colour.values.length / colour.width, out = new Float32Array(points * 3);
  for (let i = 0; i < points; i++) out.set(colour.values.subarray(i * colour.width, i * colour.width + 3), i * 3);
  return out;
}

export const modelMeshes = (model, more = {}) => model.parts.map((part) => ({ positions: part.attributes.POSITION.values, normals: part.attributes.NORMAL?.values ?? null, indices: part.indices, material: model.materials[part.material]?.name ?? '', colours: coloursOf(part.attributes.COLOR_0), attributes: ownAttributes(part), ...more }));
export const placeMeshes = (meshes) => meshes.map(({ positions, normals, indices, name, layer, colours, attributes }) => ({ positions, normals, indices, material: name, layer, colours, attributes }));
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
const RUNNER_CODE = [fileURLToPath(import.meta.url), join(STUDIO, 'pipeline', 'export', 'glb.mjs')];
const runnerPrint = (() => {
  let print = null;
  return () => (print ??= filesPrint(RUNNER_CODE));
})();
export const stampOf = ({ f, print }, version) => createHash('sha1').update(JSON.stringify([print, runnerPrint(), f.params, version])).digest('hex').slice(0, 16);

export async function builtGeometry({ f, code }, given, name, seed = 1, data = {}, level = 0) {
  const meshes = code.build({ meshes: given, up: UP, seed, name, data, level }, valuesOf(f));
  if (!Array.isArray(meshes)) throw new Error(`${f.id}: build must return a list of meshes`);
  if (!meshes.length) return null;
  return { glb: await glbOf(modelOfMeshes(`${name} ${f.id}`, meshes), { generator: `studio geometry effect ${f.id}` }), attributes: [...new Set(meshes.flatMap((mesh) => Object.keys(mesh.attributes ?? {})))].sort() };
}

export const bakeGeometry = async (...asked) => (await builtGeometry(...asked))?.glb ?? null;
