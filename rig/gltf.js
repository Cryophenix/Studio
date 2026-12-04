import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer/decoder';

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
export const FLOAT = 5126;
export const UINT = 5125;
export const USHORT = 5123;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NORMALISED = { 5120: (v) => Math.max(v / 127, -1), 5121: (v) => v / 255, 5122: (v) => Math.max(v / 32767, -1), 5123: (v) => v / 65535 };
const DROPPED_EXTENSIONS = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];

export async function readGlb(file) {
  const bytes = readFileSync(file);
  if (bytes.length < 20 || bytes.readUInt32LE(0) !== GLB_MAGIC) throw new Error(`${file} is not a .glb file`);
  const jsonLength = bytes.readUInt32LE(12);
  if (bytes.readUInt32LE(16) !== JSON_CHUNK) throw new Error(`${file}: the GLB does not start with its JSON chunk`);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
  const binAt = 20 + jsonLength;
  const bin = binAt + 8 <= bytes.length && bytes.readUInt32LE(binAt + 4) === BIN_CHUNK ? bytes.subarray(binAt + 8, binAt + 8 + bytes.readUInt32LE(binAt)) : Buffer.alloc(0);
  if ((json.buffers ?? []).some((buffer) => buffer.uri)) throw new Error(`${file}: buffers outside the GLB are not read`);
  if ((json.extensionsUsed ?? []).includes('EXT_meshopt_compression')) await MeshoptDecoder.ready;
  const views = new Map();
  const viewBytes = (index) => {
    if (views.has(index)) return views.get(index);
    const view = json.bufferViews[index];
    const meshopt = view.extensions?.EXT_meshopt_compression;
    let out;
    if (meshopt) {
      const source = bin.subarray(meshopt.byteOffset ?? 0, (meshopt.byteOffset ?? 0) + meshopt.byteLength);
      out = new Uint8Array(meshopt.count * meshopt.byteStride);
      MeshoptDecoder.decodeGltfBuffer(out, meshopt.count, meshopt.byteStride, source, meshopt.mode, meshopt.filter ?? 'NONE');
      out = Buffer.from(out.buffer);
    } else out = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    views.set(index, out);
    return out;
  };
  const cache = new Map();
  const read = (index) => {
    if (cache.has(index)) return cache.get(index);
    const accessor = json.accessors[index];
    const size = SIZES[accessor.type];
    const Type = TYPES[accessor.componentType];
    const width = Type.BYTES_PER_ELEMENT;
    const asFloat = accessor.componentType === FLOAT || accessor.normalized;
    const values = asFloat ? new Float32Array(accessor.count * size) : new Uint32Array(accessor.count * size);
    if (accessor.bufferView !== undefined) {
      const bytes = viewBytes(accessor.bufferView);
      const view = json.bufferViews[accessor.bufferView];
      const stride = view.extensions?.EXT_meshopt_compression?.byteStride ?? view.byteStride ?? size * width;
      const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[accessor.componentType];
      const norm = accessor.normalized ? NORMALISED[accessor.componentType] : null;
      for (let i = 0; i < accessor.count; i++) {
        for (let c = 0; c < size; c++) {
          const raw = data[get](i * stride + (accessor.byteOffset ?? 0) + c * width, true);
          values[i * size + c] = norm ? norm(raw) : raw;
        }
      }
    }
    if (accessor.sparse) {
      const { count, indices, values: sparseValues } = accessor.sparse;
      const at = readRaw(json, viewBytes, indices.bufferView, indices.byteOffset ?? 0, indices.componentType, count);
      const given = readRaw(json, viewBytes, sparseValues.bufferView, sparseValues.byteOffset ?? 0, accessor.componentType, count * size);
      const norm = accessor.normalized ? NORMALISED[accessor.componentType] : null;
      for (let k = 0; k < count; k++) for (let c = 0; c < size; c++) values[at[k] * size + c] = norm ? norm(given[k * size + c]) : given[k * size + c];
    }
    const out = { values, size, count: accessor.count, type: accessor.type };
    cache.set(index, out);
    return out;
  };
  return { json, read, viewBytes, file };
}

function readRaw(json, viewBytes, viewIndex, offset, componentType, count) {
  const bytes = viewBytes(viewIndex);
  const Type = TYPES[componentType];
  const copy = Buffer.from(bytes.subarray(offset, offset + count * Type.BYTES_PER_ELEMENT));
  return new Type(copy.buffer, copy.byteOffset, count);
}

export const data = (values, type, component = FLOAT) => ({ values, type, component });

function padded(bytes, fill) {
  const rest = (4 - (bytes.length % 4)) % 4;
  return rest ? Buffer.concat([bytes, Buffer.alloc(rest, fill)]) : bytes;
}

export function writeGlb(file, model) {
  const views = [];
  const accessors = [];
  const parts = [];
  let offset = 0;
  const addView = (bytes, target) => {
    const block = padded(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), 0);
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    parts.push(block);
    offset += block.length;
    return views.length - 1;
  };
  const addAccessor = (entry, target) => {
    const size = SIZES[entry.type];
    const Type = TYPES[entry.component];
    const typed = entry.values instanceof Type ? entry.values : Type.from(entry.values);
    const accessor = { bufferView: addView(typed, target), componentType: entry.component, count: typed.length / size, type: entry.type };
    if (target === ARRAY_BUFFER && entry.type === 'VEC3' && entry.component === FLOAT || entry.withBounds) {
      const min = new Array(size).fill(Infinity);
      const max = new Array(size).fill(-Infinity);
      for (let i = 0; i < typed.length; i++) {
        const c = i % size;
        if (typed[i] < min[c]) min[c] = typed[i];
        if (typed[i] > max[c]) max[c] = typed[i];
      }
      accessor.min = min;
      accessor.max = max;
    }
    accessors.push(accessor);
    return accessors.length - 1;
  };
  const meshes = model.meshes.map((mesh) => ({
    ...mesh,
    primitives: mesh.primitives.map((primitive) => {
      const out = { ...primitive, attributes: {} };
      for (const [name, entry] of Object.entries(primitive.attributes)) out.attributes[name] = addAccessor(entry, ARRAY_BUFFER);
      if (primitive.indices) out.indices = addAccessor(primitive.indices, ELEMENT_ARRAY_BUFFER);
      if (primitive.targets) out.targets = primitive.targets.map((target) => Object.fromEntries(Object.entries(target).map(([name, entry]) => [name, addAccessor(entry, ARRAY_BUFFER)])));
      return out;
    }),
  }));
  const skins = model.skins.map((skin) => ({ ...skin, inverseBindMatrices: addAccessor(skin.inverseBindMatrices) }));
  const animations = model.animations.map((animation) => {
    const samplers = [];
    const channels = animation.channels.map((channel) => {
      samplers.push({ input: addAccessor({ ...data(channel.times, 'SCALAR'), withBounds: true }), output: addAccessor(data(channel.values, channel.path === 'rotation' ? 'VEC4' : 'VEC3')), interpolation: 'LINEAR' });
      return { sampler: samplers.length - 1, target: { node: channel.node, path: channel.path } };
    });
    return { name: animation.name, channels, samplers };
  });
  const images = (model.images ?? []).map((image) => {
    const { bytes, ...rest } = image;
    return bytes ? { ...rest, bufferView: addView(bytes) } : rest;
  });
  const used = (model.extensionsUsed ?? []).filter((name) => !DROPPED_EXTENSIONS.includes(name));
  const required = (model.extensionsRequired ?? []).filter((name) => !DROPPED_EXTENSIONS.includes(name));
  const gltf = {
    asset: { version: '2.0', generator: model.generator },
    ...(used.length ? { extensionsUsed: used } : {}),
    ...(required.length ? { extensionsRequired: required } : {}),
    scene: 0,
    scenes: [{ nodes: model.roots }],
    nodes: model.nodes,
    ...(meshes.length ? { meshes } : {}),
    ...(skins.length ? { skins } : {}),
    ...(animations.length ? { animations } : {}),
    ...(model.materials?.length ? { materials: model.materials } : {}),
    ...(model.textures?.length ? { textures: model.textures } : {}),
    ...(images.length ? { images } : {}),
    ...(model.samplers?.length ? { samplers: model.samplers } : {}),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  };
  const text = padded(Buffer.from(JSON.stringify(gltf), 'utf8'), 0x20);
  const binary = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + text.length + 8 + binary.length, 8);
  const textHead = Buffer.alloc(8);
  textHead.writeUInt32LE(text.length, 0);
  textHead.writeUInt32LE(JSON_CHUNK, 4);
  const binaryHead = Buffer.alloc(8);
  binaryHead.writeUInt32LE(binary.length, 0);
  binaryHead.writeUInt32LE(BIN_CHUNK, 4);
  writeFileSync(file, Buffer.concat([header, textHead, text, binaryHead, binary]));
}

export function modelOf(source) {
  const { json, read } = source;
  const entry = (index) => {
    const accessor = json.accessors[index];
    const { values } = read(index);
    const integer = accessor.componentType !== FLOAT && !accessor.normalized;
    return data(values, accessor.type, integer ? (accessor.type === 'SCALAR' ? UINT : USHORT) : FLOAT);
  };
  const meshes = (json.meshes ?? []).map((mesh) => ({
    ...mesh,
    primitives: mesh.primitives.map((primitive) => ({
      ...primitive,
      attributes: Object.fromEntries(Object.entries(primitive.attributes).map(([name, index]) => [name, entry(index)])),
      ...(primitive.indices !== undefined ? { indices: entry(primitive.indices) } : {}),
      ...(primitive.targets ? { targets: primitive.targets.map((target) => Object.fromEntries(Object.entries(target).map(([name, index]) => [name, entry(index)]))) } : {}),
    })),
  }));
  const skins = (json.skins ?? []).map((skin) => ({ ...skin, inverseBindMatrices: entry(skin.inverseBindMatrices) }));
  const animations = (json.animations ?? []).map((animation) => ({
    name: animation.name,
    channels: animation.channels.map((channel) => ({ node: channel.target.node, path: channel.target.path, times: read(animation.samplers[channel.sampler].input).values, values: read(animation.samplers[channel.sampler].output).values })),
  }));
  return {
    generator: json.asset?.generator,
    extensionsUsed: json.extensionsUsed,
    extensionsRequired: json.extensionsRequired,
    roots: json.scenes?.[json.scene ?? 0]?.nodes ?? [],
    nodes: json.nodes.map((node) => ({ ...node })),
    meshes,
    skins,
    animations,
    materials: json.materials,
    textures: json.textures,
    images: imagesOf(source),
    samplers: json.samplers,
  };
}

export function imagesOf(source) {
  return (source.json.images ?? []).map((image) => {
    const { bufferView, ...rest } = image;
    return bufferView === undefined ? rest : { ...rest, bytes: source.viewBytes(bufferView) };
  });
}
