import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';

await MeshoptDecoder.ready;

const HEAD = 20;
const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const STEPS = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function openGlb(file, { headOnly = false } = {}) {
  const bytes = readFileSync(file), length = bytes.readUInt32LE(12), json = JSON.parse(bytes.subarray(HEAD, HEAD + length));
  if (headOnly) return { json };
  const body = bytes.subarray(HEAD + length + 8), views = new Map();
  const viewOf = (k) => {
    if (!views.has(k)) {
      const view = json.bufferViews[k], packed = view.extensions?.EXT_meshopt_compression;
      if (packed) {
        const target = new Uint8Array(packed.count * packed.byteStride);
        MeshoptDecoder.decodeGltfBuffer(target, packed.count, packed.byteStride, body.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength), packed.mode, packed.filter ?? 'NONE');
        views.set(k, target);
      } else views.set(k, Uint8Array.from(body.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)));
    }
    return views.get(k);
  };
  const read = (k, whole = false) => {
    const { bufferView, byteOffset = 0, componentType, count, type, normalized } = json.accessors[k], width = WIDTHS[type], Kind = ARRAYS[componentType], view = viewOf(bufferView);
    const stride = json.bufferViews[bufferView].extensions?.EXT_meshopt_compression?.byteStride ?? json.bufferViews[bufferView].byteStride ?? width * Kind.BYTES_PER_ELEMENT;
    const values = whole ? new Uint32Array(count * width) : new Float32Array(count * width), per = stride / Kind.BYTES_PER_ELEMENT, source = new Kind(view.buffer, view.byteOffset + byteOffset, (count - 1) * per + width), steps = normalized ? STEPS[componentType] : 1;
    for (let i = 0; i < count; i++) for (let a = 0; a < width; a++) values[i * width + a] = source[i * per + a] / steps;
    return { values, width };
  };
  return { json, read };
}

const placedBy = ({ matrix, translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1] }) => (matrix ? new Matrix4().fromArray(matrix) : new Matrix4().compose(new Vector3(...translation), new Quaternion(...rotation), new Vector3(...scale)));

function shapeOf(read, primitive, matrix) {
  const { POSITION, NORMAL, TEXCOORD_0, COLOR_0, _OCCLUSION } = primitive.attributes, positions = read(POSITION).values, normals = NORMAL === undefined ? null : read(NORMAL).values;
  const point = new Vector3(), turned = new Matrix3().getNormalMatrix(matrix);
  for (let i = 0; i < positions.length; i += 3) {
    point.fromArray(positions, i).applyMatrix4(matrix).toArray(positions, i);
    if (normals) point.fromArray(normals, i).applyMatrix3(turned).normalize().toArray(normals, i);
  }
  return {
    positions, normals,
    uvs: TEXCOORD_0 === undefined ? null : read(TEXCOORD_0).values,
    colours: COLOR_0 === undefined ? null : read(COLOR_0),
    occlusion: _OCCLUSION === undefined ? null : read(_OCCLUSION).values,
    indices: primitive.indices === undefined ? Uint32Array.from({ length: positions.length / 3 }, (_, k) => k) : read(primitive.indices, true).values,
  };
}

export function partsOf({ json, read }, whole = new Matrix4()) {
  const coarser = new Map((json.extras?.levels ?? json.scenes[json.scene ?? 0].extras?.levels ?? []).map(({ mesh, primitive, levels }) => [`${mesh}/${primitive}`, levels])), parts = [];
  const visit = (k, above) => {
    const node = json.nodes[k], matrix = above.clone().multiply(placedBy(node));
    if (node.mesh !== undefined) {
      json.meshes[node.mesh].primitives.forEach((primitive, p) => {
        const levels = [primitive, ...(coarser.get(`${node.mesh}/${p}`) ?? []).map((mesh) => (mesh === null ? primitive : json.meshes[mesh].primitives[0]))];
        parts.push({ name: node.name ?? '', material: json.materials?.[primitive.material] ?? {}, shapes: levels.map((level) => () => shapeOf(read, level, matrix)) });
      });
    }
    for (const child of node.children ?? []) visit(child, matrix);
  };
  for (const root of json.scenes[json.scene ?? 0].nodes) visit(root, whole);
  return parts;
}

