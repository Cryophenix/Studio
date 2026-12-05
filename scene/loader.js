import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { designFile } from '../catalogue/listing.js';
import { isProp, isolationOf, openScene, placeOf, placedProp, readAsync } from './nodes.js';
import { buildCode, codeKindOf } from '../catalogue/source.js';
import { placedMatrix } from '../models/frame.js';
import { preparingWaterTexture } from './water.js';
import { inSlices } from '../shared/slices.js';

export const NODE = 'node';
const DEG = Math.PI / 180;

export const fetchSceneFile = (file) => fetch(designFile(`scenes/${file}`), { cache: 'no-cache' }).then((response) => (response.ok ? response.json() : null)).catch(() => null);

const modelMeshes = async (models) => (await import('../models/placing.js')).modelMeshes(models);

export const openSceneFrom = (id, read = fetchSceneFile) => readAsync(openScene(id), read);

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

export async function loadPlace(scene, path, { read = fetchSceneFile, batch = false, build = true, meshesOf = modelMeshes } = {}) {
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
  await Promise.all(isolation.places.map(async (place) => {
    const group = groupOf(place), props = place.children.filter(isProp).map((entry) => ({ ...placedProp(entry), copy: copyOf.get(entry.path) }));
    if (!build || !props.length) return;
    const fromSource = props.filter((prop) => codeKindOf(prop.asset));
    const meshes = await meshesOf(placementsOf(props.filter((prop) => !codeKindOf(prop.asset))));
    if (meshes.length) group.add(...(batch ? [...batched(meshes.filter(repeated)), ...meshes.filter((mesh) => !repeated(mesh))] : meshes));
    if (fromSource.length) group.add(...fromSource.map(codeObject));
  }));
  root.updateMatrixWorld(true);
  return { root, groups, isolation, place: placeOf(scene, isolation) };
}
