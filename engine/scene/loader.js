import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial } from 'three';
import * as placeModule from 'virtual:studio-place-geometry';
import { keepPlaceData, layersOf, placeDataOf, placeGeometryOf, placeOpeningsOf, trianglesOf } from './places.js';
import { createSight } from './visible.js';
import { placeGeometryGroups } from './fxgeometry.js';
import { describeSurface } from './surfacechain.js';
import { lookMaterial } from './placemesh.js';
import { drawn } from '../render/switches.js';
import { projectUrl } from '../shared/project.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { designFile } from '../catalogue/listing.js';
import { isProp, isolationOf, levelOf, placeOf, placedProp, readAsync } from './nodes.js';
import { buildCode, codeKindOf } from '../catalogue/source.js';
import { placedMatrix } from '../models/frame.js';
import { preparingWaterTexture } from './water.js';
import { inSlices } from '../shared/slices.js';

const DEG = Math.PI / 180;

export const fetchSceneFile = (file) => fetch(designFile(`scenes/${file}`), { cache: 'no-cache' }).then((response) => (response.ok ? response.json() : null)).catch(() => null);

const modelMeshes = async (models) => (await import('../models/placing.js')).modelMeshes(models);
const dressSlots = async (object, asset) => (await import('../models/slots.js')).dressSlots(object, asset);

export function placementsOf(props) {
  const byAsset = new Map();
  for (const { asset, at: [x, y], level, turn, scale, path, copy } of props) {
    if (!byAsset.has(asset)) byAsset.set(asset, []);
    byAsset.get(asset).push({ at: [x, y, level ?? 0], turn: turn * DEG, scale, path, copy: copy ?? byAsset.get(asset).length + 1 });
  }
  return [...byAsset].map(([id, placements]) => ({ id, placements }));
}

function codeObject(prop) {
  const object = buildCode(prop.asset, { seed: prop.seed });
  placedMatrix(placementsOf([prop])[0].placements[0]).decompose(object.position, object.quaternion, object.scale);
  Object.assign(object.userData, { node: prop.path, asset: prop.asset, copy: prop.copy });
  return object;
}

const READERS = ['getX', 'getY', 'getZ', 'getW'];

function plainGeometry(source) {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { count, itemSize } = attribute, values = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) values[i * itemSize + k] = attribute[READERS[k]](i);
    geometry.setAttribute(name, new BufferAttribute(values, itemSize));
  }
  if (source.index) geometry.setIndex(new BufferAttribute(Uint32Array.from(source.index.array), 1));
  return geometry;
}

const signature = (mesh) => `${mesh.material.uuid}|${Object.keys(mesh.geometry.attributes).sort().join(',')}|${mesh.geometry.index ? 'indexed' : 'plain'}`;

export function batched(meshes) {
  const kept = [], byMaterial = new Map();
  for (const mesh of meshes) {
    if (Array.isArray(mesh.material) || mesh.geometry.morphAttributes?.position) {
      kept.push(mesh);
      continue;
    }
    const key = signature(mesh);
    if (!byMaterial.has(key)) byMaterial.set(key, { material: mesh.material, cast: mesh.castShadow, pieces: [], sources: [] });
    const batch = byMaterial.get(key), instance = new Matrix4(), plain = plainGeometry(mesh.geometry);
    mesh.updateMatrix();
    for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
      if (mesh.isInstancedMesh) mesh.getMatrixAt(i, instance);
      batch.pieces.push(plain.clone().applyMatrix4(mesh.isInstancedMesh ? mesh.matrix.clone().multiply(instance) : mesh.matrix));
    }
    batch.sources.push(mesh);
  }
  for (const { material, cast, pieces, sources } of byMaterial.values()) {
    const geometry = pieces.length > 1 ? mergeGeometries(pieces) : pieces[0];
    if (!geometry) {
      kept.push(...sources);
      continue;
    }
    const merged = new Mesh(geometry, material);
    Object.assign(merged, { castShadow: cast, receiveShadow: true });
    merged.userData = { batched: pieces.length, models: [...new Set(sources.map((source) => source.userData.model))] };
    kept.push(merged);
  }
  return kept;
}

const readProjectFile = (file, range) => fetch(projectUrl(file), range ? { headers: { Range: `bytes=${range.start}-${range.start + range.length - 1}` } } : {}).then((response) => {
  if (!response.ok) throw new Error(`${file}: ${response.status} ${response.statusText}`);
  if (range && response.status !== 206) throw new Error(`${file}: the server sent the whole file, not bytes ${range.start} to ${range.start + range.length - 1}`);
  return response.arrayBuffer();
}).then((bytes) => new Uint8Array(bytes));

function layerMesh(path, level, own, materials) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(own.positions, 3));
  if (own.uvs) geometry.setAttribute('uv', new BufferAttribute(own.uvs, 2));
  geometry.setIndex(new BufferAttribute(own.indices, 1));
  if (own.normals) geometry.setAttribute('normal', new BufferAttribute(own.normals, 3));
  else geometry.computeVertexNormals();
  if (own.colours) geometry.setAttribute('color', new BufferAttribute(own.colours, 3));
  for (const [name, { values, width }] of Object.entries(own.attributes)) geometry.setAttribute(name, new BufferAttribute(values, width));
  const facts = Object.fromEntries(Object.keys(own.attributes).map((name) => [name, true]));
  const key = `${path}|${own.layer}|${own.name}|${own.look}|${JSON.stringify(own.material)}|${Boolean(own.colours)}|${Object.keys(facts).sort()}`;
  if (!materials.has(key)) {
    const { colour, roughness, metalness } = own.material, said = { layer: own.layer, place: path, level, ...facts };
    const plain = describeSurface(new MeshStandardMaterial({ name: own.name, color: colour, roughness, metalness, vertexColors: Boolean(own.colours) }), said);
    const looked = own.look ? lookMaterial(own.look, plain, geometry) : { material: plain, cast: own.solid };
    materials.set(key, { material: describeSurface(looked.material, said), cast: looked.cast });
  }
  const { material, cast } = materials.get(key), mesh = new Mesh(geometry, material);
  mesh.name = `${path}:${own.layer}`;
  Object.assign(mesh, { castShadow: cast, receiveShadow: true });
  Object.assign(mesh.userData, { node: path, layer: own.layer, solid: own.solid, ...(own.look && { look: own.look }), ...(own.feature && { feature: own.feature }) });
  return mesh;
}

const shownOnPage = (own) => own.drawn && (!own.feature || drawn(own.feature));

const geometryFetched = (place) => placeGeometryOf(placeModule, place, readProjectFile);
const dataFetched = (place) => placeDataOf(placeModule, place, readProjectFile);

async function buildPlaceGeometry(place, group, materials, geometryOf) {
  const own = (await geometryOf(place)).filter(shownOnPage);
  if (!own.length) {
    if (placeModule.placeGeometry) for (const holder of await placeGeometryGroups(place.path, [], levelOf(place) ?? 0)) group.add(holder);
    return [];
  }
  const meshes = own.map((mesh) => layerMesh(place.path, levelOf(place) ?? 0, mesh, materials)), layers = new Group();
  layers.name = `${place.path}:layers`;
  layers.add(...meshes);
  await dressSlots(layers, '*');
  group.add(layers, ...(await placeGeometryGroups(place.path, meshes, levelOf(place) ?? 0)));
  return own;
}

export async function loadPlace(scene, path, { read = fetchSceneFile, geometryOf = geometryFetched, dataOf = dataFetched, batch = false, build = true, meshesOf = modelMeshes } = {}) {
  const isolation = await readAsync(isolationOf(scene, path), read);
  const groups = new Map();
  const groupOf = (entry) => {
    if (groups.has(entry.path)) return groups.get(entry.path);
    const group = new Group();
    group.name = entry.path;
    group.userData.node = entry.path;
    groups.set(entry.path, group);
    if (entry.parent) groupOf(entry.parent).add(group);
    return group;
  };
  const root = groupOf(scene.root);
  const copies = new Map(), copyOf = new Map();
  for (const prop of isolation.props) {
    copies.set(prop.written.asset, (copies.get(prop.written.asset) ?? 0) + 1);
    copyOf.set(prop.path, copies.get(prop.written.asset));
  }
  const repeated = (mesh) => copies.get(mesh.userData.model) > 1;
  if (build) await inSlices(preparingWaterTexture());
  const materials = new Map(), geometry = new Map(), data = new Map();
  await Promise.all(isolation.places.map(async (place) => {
    const group = groupOf(place), props = place.children.filter(isProp).map((entry) => ({ ...placedProp(entry), copy: copyOf.get(entry.path) }));
    data.set(place.path, await dataOf(place));
    if (build) geometry.set(place.path, await buildPlaceGeometry(place, group, materials, geometryOf));
    if (!build || !props.length) return;
    const fromSource = props.filter((prop) => codeKindOf(prop.asset));
    const meshes = await meshesOf(placementsOf(props.filter((prop) => !codeKindOf(prop.asset))));
    if (meshes.length) group.add(...(batch ? [...batched(meshes.filter(repeated)), ...meshes.filter((mesh) => !repeated(mesh))] : meshes));
    if (fromSource.length) group.add(...fromSource.map(codeObject));
  }));
  root.updateMatrixWorld(true);
  keepPlaceData(data);
  const own = [...geometry.values()].flat(), openings = await Promise.all(isolation.places.map((place) => placeOpeningsOf(placeModule, place, readProjectFile)));
  return { root, groups, isolation, sight: createSight(isolation.places, openings.flat()), place: placeOf(scene, isolation), geometry: { places: [...geometry.values()].filter((meshes) => meshes.length).length, meshes: own.length, triangles: trianglesOf(own), layers: layersOf(own) } };
}
