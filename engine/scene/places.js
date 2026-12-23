import { isProp, levelOf } from './nodes.js';
import { PLACE_LOOKS } from './placemesh.js';
import { openingProblem } from './visible.js';

const MATERIAL = { colour: '#b4b0a8', roughness: 0.8, metalness: 0 };
const loadedData = new Map();
const listeners = new Set();

const isText = (value) => typeof value === 'string' && value.length > 0;
const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value);

function meshOf(path, mesh, k) {
  const fault = (text) => new Error(`the places module: ${path}: mesh ${k} ${text}`);
  if (!isPlain(mesh)) throw fault('is not { name, layer, material?, look?, solid?, drawn?, feature?, positions, indices, normals?, uvs?, colours?, attributes? }');
  if (!isText(mesh.name)) throw fault('has no name: the name of its material, which a slot may name');
  if (!isText(mesh.layer)) throw fault('has no layer: the word effects find it by (floor, walls)');
  if (mesh.solid !== undefined && typeof mesh.solid !== 'boolean') throw fault('has a solid that is not true or false');
  if (mesh.drawn !== undefined && typeof mesh.drawn !== 'boolean') throw fault('has a drawn that is not true or false');
  if (mesh.look !== undefined && !PLACE_LOOKS.includes(mesh.look)) throw fault(`has a look ${JSON.stringify(mesh.look)}, not one of ${PLACE_LOOKS.join(', ')}`);
  if (mesh.feature !== undefined && !isText(mesh.feature)) throw fault('has a feature that is not a feature id');
  if (mesh.material !== undefined && !isPlain(mesh.material)) throw fault('has a material that is not { colour, roughness, metalness }');
  const positions = Float32Array.from(mesh.positions ?? []);
  if (!positions.length || positions.length % 3) throw fault('has positions that are not x, y, z threes');
  const points = positions.length / 3, indices = Uint32Array.from(mesh.indices ?? []);
  if (!indices.length || indices.length % 3 || indices.some((i) => i >= points)) throw fault('has indices that are not triangles of its points');
  const normals = mesh.normals ? Float32Array.from(mesh.normals) : null, uvs = mesh.uvs ? Float32Array.from(mesh.uvs) : null;
  const colours = mesh.colours ? Float32Array.from(mesh.colours) : null;
  if (normals && normals.length !== positions.length) throw fault('has a normal count unlike its point count');
  if (uvs && uvs.length !== points * 2) throw fault('has a uv count unlike its point count');
  if (colours && colours.length !== positions.length) throw fault('has a colour count unlike its point count');
  if (mesh.attributes !== undefined && !isPlain(mesh.attributes)) throw fault('has attributes that are not { <name>: { values, width } }');
  const attributes = Object.fromEntries(Object.entries(mesh.attributes ?? {}).map(([name, { values, width } = {}]) => {
    const read = Float32Array.from(values ?? []);
    if (!/^[a-z][A-Za-z0-9]*$/.test(name) || !Number.isInteger(width) || width < 1 || width > 4 || read.length !== points * width) throw fault(`has an attribute ${name} that is not { values, width } with width 1 to 4 numbers a point, named in camel case`);
    return [name, { values: read, width }];
  }));
  return { name: mesh.name, layer: mesh.layer, solid: mesh.solid !== false, drawn: mesh.drawn !== false, look: mesh.look ?? null, feature: mesh.feature ?? null, material: { ...MATERIAL, ...mesh.material }, positions, normals, indices, uvs, colours, attributes };
}

const askedWith = (entry, read) => [entry.written, { path: entry.path, level: levelOf(entry) ?? 0, read }];

export async function placeGeometryOf(module, entry, read) {
  if (isProp(entry) || !module.placeGeometry) return [];
  const given = await module.placeGeometry(...askedWith(entry, read));
  if (given === null || given === undefined) return [];
  if (!Array.isArray(given)) throw new Error(`the places module: ${entry.path}: placeGeometry returns a list of meshes, or null`);
  return given.map((mesh, k) => meshOf(entry.path, mesh, k));
}

const isPlanBox = (box) => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) && box[0] <= box[2] && box[1] <= box[3];

export async function placeBoxOf(module, entry, read) {
  if (isProp(entry) || !module.placeBox) return null;
  const given = await module.placeBox(...askedWith(entry, read));
  if (given === null || given === undefined) return null;
  if (!isPlanBox(given)) throw new Error(`the places module: ${entry.path}: placeBox returns [x0, y0, x1, y1], the plan box of its geometry, or null`);
  return given;
}

export async function placeDataOf(module, entry, read) {
  if (isProp(entry) || !module.placeData) return {};
  const given = await module.placeData(...askedWith(entry, read));
  if (given === null || given === undefined) return {};
  if (!isPlain(given)) throw new Error(`the places module: ${entry.path}: placeData returns { <name>: <value> }, or null`);
  return given;
}

export async function placeOpeningsOf(module, entry, read) {
  if (isProp(entry) || !module.placeOpenings) return [];
  const given = (await module.placeOpenings(...askedWith(entry, read))) ?? [];
  if (!Array.isArray(given)) throw new Error(`the places module: ${entry.path}: placeOpenings returns a list of { between, line, foot, top }, or null`);
  given.forEach((opening, k) => {
    const problem = openingProblem(opening);
    if (problem) throw new Error(`the places module: ${entry.path}: opening ${k}: ${problem}`);
  });
  return given;
}

export async function placeMirrorsOf(module, entry, read) {
  if (isProp(entry) || !module.placeMirrors) return null;
  return (await module.placeMirrors(...askedWith(entry, read))) ?? null;
}

export const drawnMeshes = (meshes) => meshes.filter((mesh) => mesh.drawn);
export const layersOf =(meshes) => [...new Set(meshes.map((mesh) => mesh.layer))];
export const trianglesOf = (meshes) => meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0);

export function boundsOf(meshes) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of meshes) {
    for (let i = 0; i < positions.length; i++) {
      const axis = i % 3;
      if (positions[i] < min[axis]) min[axis] = positions[i];
      if (positions[i] > max[axis]) max[axis] = positions[i];
    }
  }
  return { min, max };
}

export function keepPlaceData(byPath) {
  for (const [path, data] of byPath) loadedData.set(path, data);
  for (const listener of listeners) listener();
}

export const placeDataNamed = (name) => [...loadedData].filter(([, data]) => name in data).map(([path, data]) => ({ path, value: data[name] }));
export const onPlaceData = (listener) => listeners.add(listener);
