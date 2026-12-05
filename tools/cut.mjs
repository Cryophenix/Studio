import { readFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { writeAtomic } from './atomic.mjs';
import { primitiveOf, readable, readGlb, viewBytes, weld, writeGlb } from '../pipeline/export/glb.mjs';

const FLOAT = 5126;
const UINT = 5125;
const TYPES = { 1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4' };
const WEIGHTS = { NORMAL: 0.5, TEXCOORD_0: 1, COLOR_0: 0.5 };
export const MOST_ERROR = 0.03;

const align = (n) => (n + 3) & ~3;

function welded(gltf, primitive) {
  const { attributes, indices } = primitiveOf(gltf, primitive);
  return weld({ attributes: Object.fromEntries(attributes.map(({ name, values, width }) => [name, { values, width }])), indices });
}

function simplified({ attributes, indices }, share, error) {
  if (share >= 1) return { attributes, indices };
  const position = attributes.POSITION.values;
  const count = position.length / 3;
  const blended = Object.keys(WEIGHTS).filter((name) => attributes[name]);
  const width = blended.reduce((sum, name) => sum + attributes[name].width, 0);
  const blend = new Float32Array(count * width);
  const weights = blended.flatMap((name) => Array(attributes[name].width).fill(WEIGHTS[name]));
  for (let v = 0; v < count; v++) {
    let at = v * width;
    for (const name of blended) for (let k = 0; k < attributes[name].width; k++) blend[at++] = attributes[name].values[v * attributes[name].width + k];
  }
  const target = Math.max(3, Math.floor((indices.length / 3) * share) * 3);
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(indices), position, 3, blend, width, weights, null, target, error, []);
  const remap = new Map();
  const order = kept.map((v) => {
    if (!remap.has(v)) remap.set(v, remap.size);
    return remap.get(v);
  });
  const used = [...remap.keys()];
  const compact = Object.fromEntries(Object.entries(attributes).map(([name, { values, width: w }]) => {
    const out = new Float32Array(used.length * w);
    used.forEach((v, i) => out.set(values.subarray(v * w, v * w + w), i * w));
    return [name, { values: out, width: w }];
  }));
  return { attributes: compact, indices: Uint32Array.from(order) };
}

function dropEmpty(json) {
  const filled = (index) => index === undefined || json.accessors[index].count > 0;
  for (const mesh of json.meshes) mesh.primitives = mesh.primitives.filter((primitive) => filled(primitive.attributes.POSITION) && filled(primitive.indices));
  const renumbered = [];
  let kept = 0;
  json.meshes.forEach((mesh, m) => { renumbered[m] = mesh.primitives.length ? kept++ : null; });
  if (!kept) throw new Error('the model has no triangles');
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined) continue;
    if (renumbered[node.mesh] === null) delete node.mesh;
    else node.mesh = renumbered[node.mesh];
  }
  json.meshes = json.meshes.filter((mesh) => mesh.primitives.length);
}

export async function cut(source, target, { triangles = Infinity, error = MOST_ERROR } = {}) {
  await MeshoptSimplifier.ready;
  const gltf = readable(readGlb(readFileSync(source)));
  const { json } = gltf;
  dropEmpty(json);
  const primitives = json.meshes.flatMap((mesh) => mesh.primitives);
  const parts = primitives.map((primitive) => welded(gltf, primitive));
  const before = parts.reduce((sum, part) => sum + part.indices.length / 3, 0);
  const share = Math.min(1, triangles / before);
  const chunks = [];
  let length = 0;
  const bufferViews = [];
  const accessors = [];
  const view = (bytes, extra = {}) => {
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...extra });
    chunks.push(bytes, Buffer.alloc(align(bytes.length) - bytes.length));
    length += align(bytes.length);
    return bufferViews.length - 1;
  };
  const images = (json.images || []).map((image) => ({ ...image, bufferView: view(viewBytes(gltf, image.bufferView)) }));
  let after = 0;
  primitives.forEach((primitive, p) => {
    const { attributes, indices } = simplified(parts[p], share, error);
    after += indices.length / 3;
    for (const [name, { values, width }] of Object.entries(attributes)) {
      const accessor = { bufferView: view(Buffer.from(values.buffer, values.byteOffset, values.byteLength), { target: 34962 }), componentType: FLOAT, count: values.length / width, type: TYPES[width] };
      if (name === 'POSITION') {
        accessor.min = [0, 1, 2].map((a) => values.reduce((m, v, i) => (i % 3 === a ? Math.min(m, v) : m), Infinity));
        accessor.max = [0, 1, 2].map((a) => values.reduce((m, v, i) => (i % 3 === a ? Math.max(m, v) : m), -Infinity));
      }
      primitive.attributes[name] = accessors.push(accessor) - 1;
    }
    const list = Uint32Array.from(indices);
    primitive.indices = accessors.push({ bufferView: view(Buffer.from(list.buffer), { target: 34963 }), componentType: UINT, count: list.length, type: 'SCALAR' }) - 1;
  });
  Object.assign(json, { images, bufferViews, accessors, buffers: [{ byteLength: length }] });
  if (!json.images.length) delete json.images;
  writeAtomic(target, writeGlb(json, chunks));
  return { before, after };
}
