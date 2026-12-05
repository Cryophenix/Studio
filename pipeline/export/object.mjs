import { Matrix4 } from 'three';
import { nameOf, placed } from './glb.mjs';

const ATTRIBUTES = { position: 'POSITION', normal: 'NORMAL', tangent: 'TANGENT', uv: 'TEXCOORD_0', uv1: 'TEXCOORD_1', uv2: 'TEXCOORD_2', uv3: 'TEXCOORD_3', color: 'COLOR_0' };
const GETTERS = ['getX', 'getY', 'getZ', 'getW'];
const DOUBLE_SIDE = 2;

function valuesOf(attribute) {
  const { array, count, itemSize } = attribute;
  if (!attribute.isInterleavedBufferAttribute && !attribute.normalized && array instanceof Float32Array && array.length === count * itemSize) return array;
  const out = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) out[i * itemSize + k] = attribute[GETTERS[k]](i);
  return out;
}

function materialOf(material, name) {
  const standard = material.color && 'roughness' in material;
  return {
    name,
    ...(standard && { pbrMetallicRoughness: { baseColorFactor: [...material.color.toArray(), material.opacity ?? 1], metallicFactor: material.metalness, roughnessFactor: material.roughness } }),
    ...(material.side === DOUBLE_SIDE && { doubleSided: true }),
    ...(material.alphaTest > 0 ? { alphaMode: 'MASK', alphaCutoff: material.alphaTest } : material.transparent ? { alphaMode: 'BLEND' } : {}),
  };
}

export function modelOf(root) {
  if (!root?.isObject3D) throw new Error('the module did not give a three.js object');
  root.updateMatrixWorld(true);
  const materials = [], byName = new Map(), byObject = new Map(), parts = [];
  const slotOf = (material) => {
    if (byObject.has(material)) return byObject.get(material);
    const name = material?.name || `material_${materials.length}`;
    if (!byName.has(name)) byName.set(name, materials.push(materialOf(material ?? {}, name)) - 1);
    byObject.set(material, byName.get(name));
    return byName.get(name);
  };
  root.traverseVisible((object) => {
    if (!object.isMesh) return;
    if (object.isSkinnedMesh) throw new Error(`${object.name || 'a mesh'} is skinned; only still models are read`);
    const { geometry } = object;
    if (!geometry.attributes.position) return;
    const attributes = Object.fromEntries(Object.entries(ATTRIBUTES).filter(([key]) => geometry.attributes[key]).map(([key, name]) => [name, { values: valuesOf(geometry.attributes[key]), width: geometry.attributes[key].itemSize }]));
    const all = geometry.index ? Uint32Array.from(geometry.index.array.subarray(0, geometry.index.count)) : Uint32Array.from({ length: geometry.attributes.position.count }, (_, i) => i);
    const groups = Array.isArray(object.material)
      ? geometry.groups.map(({ start, count, materialIndex }) => ({ material: object.material[materialIndex], indices: all.subarray(start, Math.min(all.length, start + count)) }))
      : [{ material: object.material, indices: all }];
    const world = new Matrix4().fromArray(object.matrixWorld.elements);
    const matrices = object.isInstancedMesh
      ? Array.from({ length: object.count }, (_, i) => world.clone().multiply(new Matrix4().fromArray(object.instanceMatrix.array, i * 16)))
      : [world];
    for (const matrix of matrices) {
      for (const group of groups) {
        if (group.indices.length < 3) continue;
        parts.push(placed({ source: object.name || root.name, material: slotOf(group.material), attributes, indices: group.indices }, matrix));
      }
    }
  });
  return { name: nameOf(root.name || 'model'), materials, parts, extras: { ...root.userData } };
}
