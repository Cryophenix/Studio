import { writeFileSync } from 'node:fs';
import { writeGlb } from '../export/glb.mjs';

export const FLOAT = 5126;
export const UINT = 5125;
export const USHORT = 5123;
export const UBYTE = 5121;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const DROPPED_EXTENSIONS = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];

export const data = (values, type, component = FLOAT) => ({ values, type, component });

function padded(bytes, fill) {
  const rest = (4 - (bytes.length % 4)) % 4;
  return rest ? Buffer.concat([bytes, Buffer.alloc(rest, fill)]) : bytes;
}

export function glbOfModel(model) {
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
    if (entry.normalized) accessor.normalized = true;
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
    scenes: [{ nodes: model.roots, ...(model.sceneExtras ? { extras: model.sceneExtras } : {}) }],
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
  return writeGlb(gltf, parts);
}

export const writeModel = (file, model) => writeFileSync(file, glbOfModel(model));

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
    sceneExtras: json.scenes?.[json.scene ?? 0]?.extras,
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
