import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PROJECT, STUDIO } from '../../config.mjs';
import { glbOf } from '../export/glb.mjs';
import { matches } from './lodrules.js';
import { codePrint, filesPrint } from './inputs.mjs';

const UP = [0, 1, 0];
const TABLE = join(PROJECT.content, 'geometry.json');
const NOTE_KEYS = ['props', 'values'];
const PLACE_KEYS = ['glob', 'props'];
const PROPS_CHOICES = [true, 'coarsest', 'boxes', false];
const PROPS_SAID = PROPS_CHOICES.map((choice) => JSON.stringify(choice)).join(', ');
const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value);

const makerFile = (id, kind) => join(PROJECT.geometry, `${id}.${kind}`);
const isMaker = (id) => Boolean(PROJECT.geometry) && ['js', 'json'].every((kind) => existsSync(makerFile(id, kind)));

export function geometryTable() {
  if (!existsSync(TABLE)) return { table: {}, problems: [] };
  const table = JSON.parse(readFileSync(TABLE, 'utf8')), problems = [];
  if (!isPlain(table)) return { table: {}, problems: ['geometry.json: expected { "<maker of the geometry folder>": [<glob of places>, ...] }'] };
  for (const [id, places] of Object.entries(table)) {
    if (!isMaker(id)) problems.push(`geometry.json: ${id} has no ${id}.js and ${id}.json in the folder geometry of studio.config.mjs`);
    else {
      const note = JSON.parse(readFileSync(makerFile(id, 'json'), 'utf8'));
      if (Object.keys(note).some((key) => !NOTE_KEYS.includes(key)) || !isPlain(note.values) || !PROPS_CHOICES.includes(note.props)) problems.push(`${id}.json: expected { "props": ${PROPS_SAID}, "values": { "<name>": <value> } }`);
    }
    for (const one of [places].flat()) {
      if (typeof one === 'string') continue;
      if (!isPlain(one) || typeof one.glob !== 'string' || Object.keys(one).some((key) => !PLACE_KEYS.includes(key)) || !PROPS_CHOICES.includes(one.props)) problems.push(`geometry.json: ${id} takes globs or { "glob", "props": ${PROPS_SAID} }, not ${JSON.stringify(one)}`);
    }
  }
  return { table, problems };
}

const loaded = new Map();
async function makerOf(id) {
  if (!loaded.has(id)) loaded.set(id, import(pathToFileURL(makerFile(id, 'js')).href).then(({ build }) => ({ id, build, print: codePrint(makerFile(id, 'js')), ...JSON.parse(readFileSync(makerFile(id, 'json'), 'utf8')) })));
  return loaded.get(id);
}

export async function makersForPlace(path) {
  const taken = Object.entries(geometryTable().table).flatMap(([id, places]) => [places].flat().filter((one) => matches(path, one.glob ?? one)).slice(0, 1).map((one) => [id, one.props]));
  return Promise.all(taken.map(async ([id, props]) => {
    const maker = await makerOf(id);
    return { ...maker, props: props ?? maker.props };
  }));
}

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
export const stampOf = ({ values, print }) => createHash('sha1').update(JSON.stringify([print, runnerPrint(), values])).digest('hex').slice(0, 16);

export async function builtGeometry({ id, build, values }, given, name, { data = {}, level = 0 } = {}) {
  const meshes = build({ meshes: given, up: UP, seed: seedOf(name), name, data, level }, values);
  if (!Array.isArray(meshes)) throw new Error(`${id}: build must return a list of meshes`);
  return meshes.length ? glbOf(modelOfMeshes(`${name} ${id}`, meshes), { generator: `studio geometry ${id}` }) : null;
}
