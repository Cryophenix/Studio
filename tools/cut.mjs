import { MeshoptSimplifier } from 'meshoptimizer';
import { writeAtomic } from './atomic.mjs';
import { readGlb } from './files.mjs';

const GLB = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const FLOAT = 5126;
const UINT = 5125;
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const WEIGHTS = { NORMAL: 0.5, TEXCOORD_0: 1, COLOR_0: 0.5 };
const MOST_ERROR = 0.03;

const align = (n) => (n + 3) & ~3;

function values(gltf, bin, index) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  if (accessor.sparse || view.byteStride) throw new Error('strided or sparse accessors are not cut');
  if (![FLOAT, UINT].includes(accessor.componentType)) throw new Error(`accessor component type ${accessor.componentType} is not cut`);
  const start = bin.byteOffset + (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const count = accessor.count * WIDTHS[accessor.type];
  const Type = accessor.componentType === FLOAT ? Float32Array : Uint32Array;
  return new Type(bin.buffer.slice(start, start + count * 4));
}

function simplified(gltf, bin, primitive, share) {
  const attributes = Object.fromEntries(Object.entries(primitive.attributes).map(([name, index]) => [name, { data: values(gltf, bin, index), width: WIDTHS[gltf.accessors[index].type] }]));
  const position = attributes.POSITION.data;
  const count = position.length / 3;
  const indices = primitive.indices === undefined ? Uint32Array.from({ length: count }, (_, i) => i) : values(gltf, bin, primitive.indices);
  const blended = Object.keys(WEIGHTS).filter((name) => attributes[name]);
  const width = blended.reduce((sum, name) => sum + attributes[name].width, 0);
  const blend = new Float32Array(count * width);
  const weights = blended.flatMap((name) => Array(attributes[name].width).fill(WEIGHTS[name]));
  for (let v = 0; v < count; v++) {
    let at = v * width;
    for (const name of blended) for (let k = 0; k < attributes[name].width; k++) blend[at++] = attributes[name].data[v * attributes[name].width + k];
  }
  const target = Math.max(3, Math.floor((indices.length / 3) * share) * 3);
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(indices, position, 3, blend, width, weights, null, target, MOST_ERROR, []);
  const remap = new Map();
  const order = kept.map((v) => {
    if (!remap.has(v)) remap.set(v, remap.size);
    return remap.get(v);
  });
  const used = [...remap.keys()];
  const compact = Object.fromEntries(Object.entries(attributes).map(([name, { data, width: w }]) => {
    const out = new Float32Array(used.length * w);
    used.forEach((v, i) => out.set(data.subarray(v * w, v * w + w), i * w));
    return [name, { data: out, width: w }];
  }));
  return { attributes: compact, indices: Uint32Array.from(order) };
}

function dropEmpty(gltf) {
  const filled = (index) => index === undefined || gltf.accessors[index].count > 0;
  for (const mesh of gltf.meshes) mesh.primitives = mesh.primitives.filter((primitive) => filled(primitive.attributes.POSITION) && filled(primitive.indices));
  const renumbered = [];
  let kept = 0;
  gltf.meshes.forEach((mesh, m) => { renumbered[m] = mesh.primitives.length ? kept++ : null; });
  if (!kept) throw new Error('the model has no triangles');
  for (const node of gltf.nodes ?? []) {
    if (node.mesh === undefined) continue;
    if (renumbered[node.mesh] === null) delete node.mesh;
    else node.mesh = renumbered[node.mesh];
  }
  gltf.meshes = gltf.meshes.filter((mesh) => mesh.primitives.length);
}

export async function cut(source, target, wanted) {
  await MeshoptSimplifier.ready;
  const { gltf, bin } = readGlb(source);
  dropEmpty(gltf);
  const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives);
  const before = primitives.reduce((sum, p) => sum + gltf.accessors[p.indices ?? p.attributes.POSITION].count, 0) / 3;
  const share = Math.min(1, wanted / before);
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
  const images = (gltf.images || []).map((image) => {
    const old = gltf.bufferViews[image.bufferView];
    return { ...image, bufferView: view(bin.subarray(old.byteOffset || 0, (old.byteOffset || 0) + old.byteLength)) };
  });
  const type = (width) => Object.keys(WIDTHS).find((key) => WIDTHS[key] === width);
  let after = 0;
  for (const primitive of primitives) {
    const { attributes, indices } = simplified(gltf, bin, primitive, share);
    after += indices.length / 3;
    for (const [name, { data, width }] of Object.entries(attributes)) {
      const accessor = { bufferView: view(Buffer.from(data.buffer), { target: 34962 }), componentType: FLOAT, count: data.length / width, type: type(width) };
      if (name === 'POSITION') {
        accessor.min = [0, 1, 2].map((a) => data.reduce((m, v, i) => (i % 3 === a ? Math.min(m, v) : m), Infinity));
        accessor.max = [0, 1, 2].map((a) => data.reduce((m, v, i) => (i % 3 === a ? Math.max(m, v) : m), -Infinity));
      }
      primitive.attributes[name] = accessors.push(accessor) - 1;
    }
    primitive.indices = accessors.push({ bufferView: view(Buffer.from(indices.buffer), { target: 34963 }), componentType: UINT, count: indices.length, type: 'SCALAR' }) - 1;
  }
  Object.assign(gltf, { images, bufferViews, accessors, buffers: [{ byteLength: length }] });
  const text = Buffer.from(JSON.stringify(gltf), 'utf8');
  const json = Buffer.concat([text, Buffer.alloc(align(text.length) - text.length, 0x20)]);
  const head = Buffer.alloc(28);
  head.writeUInt32LE(GLB, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + json.length + length, 8);
  head.writeUInt32LE(json.length, 12);
  head.writeUInt32LE(JSON_CHUNK, 16);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(length, 0);
  binHead.writeUInt32LE(BIN_CHUNK, 4);
  writeAtomic(target, Buffer.concat([head.subarray(0, 20), json, binHead, ...chunks]));
  return { before, after };
}
