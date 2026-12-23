import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { Matrix4, Quaternion, Vector3 } from 'three';

await MeshoptDecoder.ready;

const GLB = { magic: 0x46546c67, json: 0x4e4f534a, bin: 0x004e4942 };
const LFS_POINTER = 'version https://git-lfs.github.com/spec/v1';
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const TYPED = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const TRIANGLES = 4;
const COMPONENTS = { 5120: [1, 'getInt8', 127], 5121: [1, 'getUint8', 255], 5122: [2, 'getInt16', 32767], 5123: [2, 'getUint16', 65535], 5125: [4, 'getUint32', 0], 5126: [4, 'getFloat32', 0] };
const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126, UINT = 5125, USHORT = 5123, SHORT = 5122, UBYTE = 5121, BYTE = 5120;
const bounds1 = (list) => ({ min: [Math.min(...list)], max: [Math.max(...list)] });
const TYPE = { 1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4' };
const KEPT = /^(POSITION|NORMAL|TANGENT|TEXCOORD_\d+|COLOR_\d+)$/;
const MESHOPT = 'EXT_meshopt_compression';
const QUANTIZED = 'KHR_mesh_quantization';
const WEBP = 'EXT_texture_webp';
const UNUSED = 0xffffffff;
const BITS = JSON.parse(readFileSync(new URL('../bake/lod.json', import.meta.url), 'utf8')).make.bits;

const align = (n) => (n + 3) & ~3;

export function readGlb(bytes) {
  if (bytes.subarray(0, LFS_POINTER.length).toString('latin1') === LFS_POINTER) throw new Error('only a git LFS pointer: the model itself has not been fetched here');
  if (bytes.length < 20 || bytes.readUInt32LE(0) !== GLB.magic) throw new Error('not a binary glTF');
  let json = null, bin = null;
  for (let at = 12; at < bytes.length;) {
    const length = bytes.readUInt32LE(at), type = bytes.readUInt32LE(at + 4), body = bytes.subarray(at + 8, at + 8 + length);
    if (type === GLB.json) json = JSON.parse(body.toString('utf8'));
    if (type === GLB.bin) bin = body;
    at += 8 + length;
  }
  if (!json) throw new Error('no JSON chunk');
  if ((json.buffers ?? []).some((buffer) => buffer.uri)) throw new Error('buffers outside the GLB are not read');
  return { json, bin: bin ?? Buffer.alloc(0) };
}

export const imagesOfTexture = (texture) => [texture.source, ...Object.values(texture.extensions ?? {}).map((extension) => extension?.source)].filter(Number.isInteger);

export function renumberedTexture(texture, imageTo) {
  const { source, extensions, ...rest } = texture;
  return {
    ...rest,
    ...(source !== undefined && { source: imageTo(source) }),
    ...(extensions && { extensions: Object.fromEntries(Object.entries(extensions).map(([name, extension]) => [name, Number.isInteger(extension?.source) ? { ...extension, source: imageTo(extension.source) } : extension])) }),
  };
}

export function brokenIndices(json) {
  const broken = [];
  const named = (where, index, list) => {
    if (index === undefined) return;
    const held = (json[list] ?? []).length;
    if (!Number.isInteger(index) || index < 0 || index >= held) broken.push(`${where} names ${list} ${index}, and the file holds ${held}`);
  };
  const textureUses = (where, value) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, inner] of Object.entries(value)) {
      if (key.endsWith('Texture') && inner && typeof inner === 'object' && 'index' in inner) named(`${where}.${key}`, inner.index, 'textures');
      textureUses(`${where}.${key}`, inner);
    }
  };
  named('scene', json.scene, 'scenes');
  (json.scenes ?? []).forEach((scene, k) => (scene.nodes ?? []).forEach((node, n) => named(`scenes[${k}].nodes[${n}]`, node, 'nodes')));
  (json.nodes ?? []).forEach((node, k) => {
    (node.children ?? []).forEach((child, n) => named(`nodes[${k}].children[${n}]`, child, 'nodes'));
    named(`nodes[${k}].mesh`, node.mesh, 'meshes');
    named(`nodes[${k}].skin`, node.skin, 'skins');
    named(`nodes[${k}].camera`, node.camera, 'cameras');
  });
  (json.meshes ?? []).forEach((mesh, k) => (mesh.primitives ?? []).forEach((primitive, p) => {
    const where = `meshes[${k}].primitives[${p}]`;
    for (const [name, index] of Object.entries(primitive.attributes ?? {})) named(`${where}.attributes.${name}`, index, 'accessors');
    named(`${where}.indices`, primitive.indices, 'accessors');
    named(`${where}.material`, primitive.material, 'materials');
    (primitive.targets ?? []).forEach((target, t) => { for (const [name, index] of Object.entries(target)) named(`${where}.targets[${t}].${name}`, index, 'accessors'); });
  }));
  (json.accessors ?? []).forEach((accessor, k) => {
    named(`accessors[${k}].bufferView`, accessor.bufferView, 'bufferViews');
    named(`accessors[${k}].sparse.indices.bufferView`, accessor.sparse?.indices?.bufferView, 'bufferViews');
    named(`accessors[${k}].sparse.values.bufferView`, accessor.sparse?.values?.bufferView, 'bufferViews');
  });
  (json.bufferViews ?? []).forEach((view, k) => {
    named(`bufferViews[${k}].buffer`, view.buffer, 'buffers');
    for (const [name, extension] of Object.entries(view.extensions ?? {})) named(`bufferViews[${k}].extensions.${name}.buffer`, extension?.buffer, 'buffers');
  });
  (json.skins ?? []).forEach((skin, k) => {
    (skin.joints ?? []).forEach((joint, j) => named(`skins[${k}].joints[${j}]`, joint, 'nodes'));
    named(`skins[${k}].skeleton`, skin.skeleton, 'nodes');
    named(`skins[${k}].inverseBindMatrices`, skin.inverseBindMatrices, 'accessors');
  });
  (json.animations ?? []).forEach((animation, k) => {
    (animation.channels ?? []).forEach((channel, c) => {
      const held = (animation.samplers ?? []).length;
      if (!Number.isInteger(channel.sampler) || channel.sampler < 0 || channel.sampler >= held) broken.push(`animations[${k}].channels[${c}].sampler names sampler ${channel.sampler}, and the clip holds ${held}`);
      named(`animations[${k}].channels[${c}].target.node`, channel.target?.node, 'nodes');
    });
    (animation.samplers ?? []).forEach((sampler, n) => {
      named(`animations[${k}].samplers[${n}].input`, sampler.input, 'accessors');
      named(`animations[${k}].samplers[${n}].output`, sampler.output, 'accessors');
    });
  });
  (json.textures ?? []).forEach((texture, k) => {
    named(`textures[${k}].source`, texture.source, 'images');
    for (const [name, extension] of Object.entries(texture.extensions ?? {})) named(`textures[${k}].extensions.${name}.source`, extension?.source, 'images');
    named(`textures[${k}].sampler`, texture.sampler, 'samplers');
  });
  (json.images ?? []).forEach((image, k) => named(`images[${k}].bufferView`, image.bufferView, 'bufferViews'));
  (json.materials ?? []).forEach((material, k) => textureUses(`materials[${k}]`, material));
  return broken;
}

const GLB_HEAD = 20;

export function glbJsonOf(file) {
  const handle = openSync(file, 'r');
  try {
    const head = Buffer.alloc(GLB_HEAD);
    if (readSync(handle, head, 0, GLB_HEAD, 0) < GLB_HEAD || head.readUInt32LE(0) !== GLB.magic || head.readUInt32LE(16) !== GLB.json) return null;
    const body = Buffer.alloc(head.readUInt32LE(12));
    readSync(handle, body, 0, body.length, GLB_HEAD);
    return JSON.parse(body.toString('utf8'));
  } finally {
    closeSync(handle);
  }
}

export function openGlb(file) {
  let gltf;
  try {
    gltf = readGlb(readFileSync(file));
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
  const views = new Map(), accessors = new Map();
  const decoded = (index) => {
    if (!views.has(index)) views.set(index, decodedView(gltf, index));
    return views.get(index);
  };
  const read = (index) => {
    if (!accessors.has(index)) accessors.set(index, accessorValues(gltf.json, decoded, index));
    return accessors.get(index);
  };
  return { json: gltf.json, bin: gltf.bin, read, viewBytes: decoded, file };
}

function decodedView(gltf, index) {
  const meshopt = gltf.json.bufferViews[index].extensions?.[MESHOPT];
  if (!meshopt) return viewBytes(gltf, index);
  const source = gltf.bin.subarray(meshopt.byteOffset ?? 0, (meshopt.byteOffset ?? 0) + meshopt.byteLength);
  const target = new Uint8Array(meshopt.count * meshopt.byteStride);
  MeshoptDecoder.decodeGltfBuffer(target, meshopt.count, meshopt.byteStride, source, meshopt.mode, meshopt.filter ?? 'NONE');
  return Buffer.from(target.buffer);
}

function accessorValues(json, bytesOf, index, Out) {
  const accessor = json.accessors[index], size = SIZES[accessor.type];
  const [width, getter, most] = COMPONENTS[accessor.componentType];
  const scale = accessor.normalized && most ? most : 0;
  const signed = getter.startsWith('getInt');
  const value = (v) => (scale ? Math.max(v / scale, -1) : v);
  const values = new (Out ?? (accessor.componentType === FLOAT || scale || signed ? Float32Array : Uint32Array))(accessor.count * size);
  const raw = (view, offset, componentType, count) => {
    const Type = TYPED[componentType];
    const copy = Buffer.from(bytesOf(view).subarray(offset, offset + count * COMPONENTS[componentType][0]));
    return new Type(copy.buffer, copy.byteOffset, count);
  };
  if (accessor.bufferView !== undefined) {
    const bytes = bytesOf(accessor.bufferView), view = json.bufferViews[accessor.bufferView];
    const stride = view.extensions?.[MESHOPT]?.byteStride ?? view.byteStride ?? size * width;
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < accessor.count; i++) for (let c = 0; c < size; c++) values[i * size + c] = value(data[getter](i * stride + (accessor.byteOffset ?? 0) + c * width, true));
  }
  if (accessor.sparse) {
    const { count, indices, values: given } = accessor.sparse;
    const at = raw(indices.bufferView, indices.byteOffset ?? 0, indices.componentType, count);
    const set = raw(given.bufferView, given.byteOffset ?? 0, accessor.componentType, count * size);
    for (let k = 0; k < count; k++) for (let c = 0; c < size; c++) values[at[k] * size + c] = value(set[k * size + c]);
  }
  return { values, size, count: accessor.count, type: accessor.type };
}

export function writeGlb(json, chunks) {
  const text = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonChunk = Buffer.concat([text, Buffer.alloc(align(text.length) - text.length, 0x20)]);
  const binChunk = Buffer.concat(chunks);
  const header = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8);
  header.writeUInt32LE(GLB.magic, 0);
  header.writeUInt32LE(2, 4);
  const binary = binChunk.length ? [binHead, binChunk] : [];
  header.writeUInt32LE(12 + 8 + jsonChunk.length + (binChunk.length ? 8 + binChunk.length : 0), 8);
  jsonHead.writeUInt32LE(jsonChunk.length, 0);
  jsonHead.writeUInt32LE(GLB.json, 4);
  binHead.writeUInt32LE(binChunk.length, 0);
  binHead.writeUInt32LE(GLB.bin, 4);
  return Buffer.concat([header, jsonHead, jsonChunk, ...binary]);
}

export function viewBytes({ json, bin }, index) {
  const view = json.bufferViews[index];
  if ((view.buffer ?? 0) !== 0) throw new Error('only the binary chunk is read');
  return bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength);
}

const READ = new Set([MESHOPT, QUANTIZED, WEBP, 'KHR_texture_transform']);
const PASSED = /^KHR_materials_/;
const WHY_REFUSED = {
  KHR_draco_mesh_compression: 'its geometry is Draco-compressed and the Studio has no Draco decoder; pack it with meshopt instead',
  KHR_texture_basisu: 'its textures are KTX2, and only jpeg, png or webp images are read',
  EXT_mesh_gpu_instancing: 'its instances are not read, so only one copy would be kept',
  KHR_materials_variants: 'its variants would be lost',
};

export function readable(gltf) {
  const refused = (gltf.json.extensionsRequired ?? []).filter((name) => (!READ.has(name) && !PASSED.test(name)) || WHY_REFUSED[name]);
  if (refused.length) throw new Error(refused.map((name) => `needs ${name}: ${WHY_REFUSED[name] ?? 'it is not read here, so the result could be wrong'}`).join('; '));
  return unpacked(gltf);
}

function unpacked(gltf) {
  const { json, bin } = gltf;
  if (!(json.bufferViews ?? []).some((view) => view.extensions?.[MESHOPT])) return gltf;
  const chunks = [];
  let length = 0;
  const bufferViews = json.bufferViews.map((view, index) => {
    const meshopt = view.extensions?.[MESHOPT];
    const bytes = decodedView(gltf, index);
    const others = Object.fromEntries(Object.entries(view.extensions ?? {}).filter(([name]) => name !== MESHOPT));
    const plain = { ...view, buffer: 0, byteOffset: length, byteLength: bytes.length, ...(meshopt?.mode === 'ATTRIBUTES' && { byteStride: meshopt.byteStride }) };
    if (Object.keys(others).length) plain.extensions = others;
    else delete plain.extensions;
    chunks.push(bytes, Buffer.alloc(align(bytes.length) - bytes.length));
    length += align(bytes.length);
    return plain;
  });
  const without = (names) => names?.filter((name) => name !== MESHOPT);
  const out = { ...json, bufferViews, buffers: [{ byteLength: length }], extensionsUsed: without(json.extensionsUsed), extensionsRequired: without(json.extensionsRequired) };
  for (const key of ['extensionsUsed', 'extensionsRequired']) if (!out[key]?.length) delete out[key];
  return { json: out, bin: Buffer.concat(chunks) };
}

function readAccessor(gltf, index, Out = Float32Array) {
  const { values, size } = accessorValues(gltf.json, (view) => decodedView(gltf, view), index, Out);
  return { values, width: size };
}

export function primitiveOf(gltf, primitive) {
  if ((primitive.mode ?? TRIANGLES) !== TRIANGLES) throw new Error(`primitive mode ${primitive.mode} is not triangles`);
  if (primitive.targets) throw new Error('morph targets are not kept');
  const attributes = Object.entries(primitive.attributes).map(([name, index]) => ({ name, ...readAccessor(gltf, index) }));
  const position = attributes.find((a) => a.name === 'POSITION');
  const count = position.values.length / 3;
  const indices = primitive.indices === undefined ? Uint32Array.from({ length: count }, (_, i) => i) : readAccessor(gltf, primitive.indices, Uint32Array).values;
  const material = gltf.json.materials?.[primitive.material];
  return { attributes, position: position.values, count, indices, material: primitive.material, cards: material?.alphaMode === 'MASK' };
}

export const nameOf = (words) => String(words).trim().replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'model';

function localMatrix(node) {
  if (node.matrix) return new Matrix4().fromArray(node.matrix);
  return new Matrix4().compose(new Vector3(...(node.translation ?? [0, 0, 0])), new Quaternion(...(node.rotation ?? [0, 0, 0, 1])), new Vector3(...(node.scale ?? [1, 1, 1])));
}

export function placed(part, matrix) {
  const m = matrix.elements;
  if (m.every((value, k) => value === (k % 5 === 0 ? 1 : 0))) return part;
  const n = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const det = n[0] * (n[4] * n[8] - n[5] * n[7]) - n[3] * (n[1] * n[8] - n[2] * n[7]) + n[6] * (n[1] * n[5] - n[2] * n[4]);
  const inverse = [
    n[4] * n[8] - n[5] * n[7], n[2] * n[7] - n[1] * n[8], n[1] * n[5] - n[2] * n[4],
    n[5] * n[6] - n[3] * n[8], n[0] * n[8] - n[2] * n[6], n[2] * n[3] - n[0] * n[5],
    n[3] * n[7] - n[4] * n[6], n[1] * n[6] - n[0] * n[7], n[0] * n[4] - n[1] * n[3],
  ];
  const attributes = {};
  for (const [name, { values, width }] of Object.entries(part.attributes)) {
    const out = values instanceof Float32Array ? values.slice() : Float32Array.from(values);
    if (name === 'POSITION') {
      for (let i = 0; i < out.length; i += 3) {
        const x = values[i], y = values[i + 1], z = values[i + 2];
        out[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
        out[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        out[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      }
    } else if (name === 'NORMAL' || name === 'TANGENT') {
      const r = name === 'NORMAL' ? [inverse[0], inverse[3], inverse[6], inverse[1], inverse[4], inverse[7], inverse[2], inverse[5], inverse[8]] : n, side = name === 'NORMAL' && det < 0 ? -1 : 1;
      for (let i = 0; i < out.length; i += width) {
        const x = values[i], y = values[i + 1], z = values[i + 2];
        const nx = r[0] * x + r[3] * y + r[6] * z, ny = r[1] * x + r[4] * y + r[7] * z, nz = r[2] * x + r[5] * y + r[8] * z;
        const length = (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1) * side;
        out[i] = nx / length;
        out[i + 1] = ny / length;
        out[i + 2] = nz / length;
        if (width === 4) out[i + 3] = values[i + 3] * Math.sign(det || 1);
      }
    }
    attributes[name] = { values: out, width };
  }
  const indices = new Uint32Array(part.indices);
  if (det < 0) for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
  return { ...part, attributes, indices };
}

function resolvedTextures(json, pictures) {
  const pictureOf = ({ index, ...rest }) => {
    const texture = json.textures[index];
    const source = texture.source ?? texture.extensions?.[WEBP]?.source;
    return { ...rest, picture: { image: pictures[source], sampler: json.samplers?.[texture.sampler] ?? null } };
  };
  const walk = (value) => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, /Texture$/.test(key) && inner?.index !== undefined ? pictureOf(inner) : walk(inner)]));
  };
  return walk;
}

export function placedNodes(json) {
  const out = [];
  const visit = (index, parent) => {
    const node = json.nodes[index];
    const world = parent.clone().multiply(localMatrix(node));
    out.push({ index, node, world });
    for (const child of node.children ?? []) visit(child, world);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  const children = new Set((json.nodes ?? []).flatMap((node) => node.children ?? []));
  for (const root of scene?.nodes ?? (json.nodes ?? []).map((_, k) => k).filter((k) => !children.has(k))) visit(root, new Matrix4());
  return out;
}

function coarsestPrimitives(json) {
  const coarsest = new Map();
  for (const { mesh, primitive, levels = [] } of json.extras?.levels ?? []) {
    const last = levels.filter((level) => level !== null).at(-1);
    if (last !== undefined) coarsest.set(`${mesh}|${primitive}`, json.meshes[last].primitives[0]);
  }
  return (mesh, k, primitive) => coarsest.get(`${mesh}|${k}`) ?? primitive;
}

export function readModel(file, { coarsest = false } = {}) {
  let gltf;
  try {
    gltf = readable(readGlb(readFileSync(file)));
  } catch (error) {
    throw new Error(`${basename(file)} ${error.message}`);
  }
  const { json, bin } = gltf;
  if (json.skins?.length) throw new Error(`${basename(file)} is skinned; only still models are read`);
  const pictures = (json.images ?? []).map((image, k) => {
    if (image.bufferView === undefined && image.uri && !image.uri.startsWith('data:')) return { bytes: readFileSync(join(dirname(file), decodeURIComponent(image.uri))), mimeType: image.mimeType, name: image.name };
    if (image.bufferView === undefined) throw new Error(`${basename(file)}: image ${image.name ?? k} is neither embedded nor a file beside it`);
    const view = json.bufferViews[image.bufferView];
    return { bytes: bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength), mimeType: image.mimeType, name: image.name };
  });
  const resolve = resolvedTextures(json, pictures);
  const materials = (json.materials ?? []).map((material, k) => ({ ...resolve(material), name: material.name || `material_${k}` }));
  const fallback = materials.length;
  const parts = [], levelOf = coarsest ? coarsestPrimitives(json) : (mesh, k, primitive) => primitive;
  for (const { index, node, world } of placedNodes(json)) {
    const mesh = json.meshes?.[node.mesh];
    for (const [k, written] of (mesh?.primitives ?? []).entries()) {
      const primitive = levelOf(node.mesh, k, written);
      const read = primitiveOf(gltf, primitive);
      if (!read.indices.length) continue;
      const attributes = Object.fromEntries(read.attributes.filter((a) => KEPT.test(a.name)).map(({ name, values, width }) => [name, { values, width }]));
      const material = primitive.material ?? fallback;
      parts.push(placed({ source: node.name ?? mesh.name ?? `node ${index}`, material, attributes, indices: read.indices }, world));
    }
  }
  if (parts.some((part) => part.material === fallback)) materials.push({ name: 'default' });
  return { name: nameOf(basename(file, extname(file))), materials, parts, extras: {} };
}

export function weld(part) {
  const names = Object.keys(part.attributes);
  const count = part.attributes.POSITION.values.length / 3;
  const keys = new Map(), remap = new Uint32Array(count), kept = [];
  for (let v = 0; v < count; v++) {
    const key = names.map((name) => {
      const { values, width } = part.attributes[name];
      return Array.from(values.subarray(v * width, v * width + width)).join(',');
    }).join('|');
    if (!keys.has(key)) {
      keys.set(key, kept.length);
      kept.push(v);
    }
    remap[v] = keys.get(key);
  }
  const attributes = Object.fromEntries(names.map((name) => {
    const { values, width } = part.attributes[name];
    const out = new Float32Array(kept.length * width);
    kept.forEach((v, i) => out.set(values.subarray(v * width, v * width + width), i * width));
    return [name, { values: out, width }];
  }));
  return { ...part, attributes, indices: part.indices.map((v) => remap[v]) };
}

function textureWriter(json) {
  const images = new Map(), textures = new Map(), samplers = new Map();
  const add = (map, key, make) => {
    if (!map.has(key)) map.set(key, make(map.size));
    return map.get(key);
  };
  const write = (value) => {
    if (Array.isArray(value)) return value.map(write);
    if (!value || typeof value !== 'object') return value;
    if (value.picture) {
      const { picture: { image, sampler }, ...rest } = value;
      const hash = createHash('sha1').update(image.bytes).digest('hex');
      const imageIndex = add(images, hash, (index) => ({ index, image }));
      const samplerIndex = sampler ? add(samplers, JSON.stringify(sampler), (index) => ({ index, sampler })).index : undefined;
      const texture = add(textures, `${imageIndex.index}/${samplerIndex}`, (index) => ({ index, webp: image.mimeType === 'image/webp', source: imageIndex.index, sampler: samplerIndex }));
      return { ...rest, index: texture.index };
    }
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, write(inner)]));
  };
  const finish = (view) => {
    if (images.size) json.images = [...images.values()].map(({ image }) => ({ ...(image.name && { name: image.name }), mimeType: image.mimeType, bufferView: view(image.bytes) }));
    if (samplers.size) json.samplers = [...samplers.values()].map(({ sampler }) => sampler);
    if (textures.size) {
      json.textures = [...textures.values()].map(({ webp, source, sampler }) => ({ ...(sampler !== undefined && { sampler }), ...(webp ? { extensions: { [WEBP]: { source } } } : { source }) }));
      if (json.textures.some((texture) => texture.extensions)) json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), WEBP])];
    }
  };
  return { write, finish };
}

function bounds(values) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < values.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (values[i + k] < min[k]) min[k] = values[i + k];
      if (values[i + k] > max[k]) max[k] = values[i + k];
    }
  }
  return { min, max };
}

function binary() {
  const chunks = [], bufferViews = [], accessors = [];
  let length = 0;
  const put = (bytes) => {
    const at = length;
    chunks.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), Buffer.alloc(align(bytes.byteLength) - bytes.byteLength));
    length += align(bytes.byteLength);
    return at;
  };
  const view = (bytes, target) => bufferViews.push({ buffer: 0, byteOffset: put(bytes), byteLength: bytes.byteLength, ...(target && { target }) }) - 1;
  return { chunks, bufferViews, accessors, put, view, length: () => length };
}

function plainPacker() {
  const { chunks, bufferViews, accessors, view, length } = binary();
  const primitive = ({ attributes, indices }) => ({
    attributes: Object.fromEntries(Object.entries(attributes).map(([name, { values, width }]) => {
      const accessor = { bufferView: view(values, ARRAY_BUFFER), componentType: FLOAT, count: values.length / width, type: TYPE[width] };
      if (name === 'POSITION') Object.assign(accessor, bounds(values));
      return [name, accessors.push(accessor) - 1];
    })),
    indices: accessors.push({ bufferView: view(indices, ELEMENT_ARRAY_BUFFER), componentType: UINT, count: indices.length, type: 'SCALAR' }) - 1,
  });
  return { view, primitive, accessors, bufferViews, chunks, buffers: () => [{ byteLength: length() }], extensions: [] };
}

export function meshoptPacker(bits = BITS) {
  const { chunks, bufferViews, accessors, put, view, length } = binary();
  let fallback = 0;
  const encoded = (bytes, count, stride, mode, filter, target) => {
    const byteOffset = put(bytes);
    bufferViews.push({ buffer: 1, byteOffset: fallback, byteLength: count * stride, ...(mode === 'ATTRIBUTES' && { byteStride: stride }), target, extensions: { [MESHOPT]: { buffer: 0, byteOffset, byteLength: bytes.length, byteStride: stride, count, mode, ...(filter && { filter }) } } });
    fallback += align(count * stride);
    return bufferViews.length - 1;
  };
  const attribute = ({ name, values, width }, count) => {
    if (name.startsWith('JOINTS_')) {
      const small = values.every((value) => value < 256), list = small ? Uint8Array.from(values) : Uint16Array.from(values), stride = width * list.BYTES_PER_ELEMENT;
      const bufferView = encoded(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(list.buffer), count, stride, 'ATTRIBUTES'), count, stride, 'ATTRIBUTES', null, ARRAY_BUFFER);
      return accessors.push({ bufferView, componentType: small ? UBYTE : USHORT, count, type: TYPE[width] }) - 1;
    }
    if (name === 'NORMAL') {
      const four = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) four.set([values[3 * i], values[3 * i + 1], values[3 * i + 2], 1], 4 * i);
      const bufferView = encoded(MeshoptEncoder.encodeGltfBuffer(MeshoptEncoder.encodeFilterOct(four, count, 4, bits.normal), count, 4, 'ATTRIBUTES'), count, 4, 'ATTRIBUTES', 'OCTAHEDRAL', ARRAY_BUFFER);
      return accessors.push({ bufferView, componentType: BYTE, normalized: true, count, type: 'VEC3' }) - 1;
    }
    const stride = width * 4, precision = { POSITION: bits.position, TEXCOORD_0: bits.uv, COLOR_0: bits.color }[name] ?? bits.position;
    const bufferView = encoded(MeshoptEncoder.encodeGltfBuffer(MeshoptEncoder.encodeFilterExp(values, count, stride, precision, 'Separate'), count, stride, 'ATTRIBUTES'), count, stride, 'ATTRIBUTES', 'EXPONENTIAL', ARRAY_BUFFER);
    const accessor = { bufferView, componentType: FLOAT, count, type: TYPE[width] };
    if (name === 'POSITION') {
      const { min, max } = bounds(values), slack = 2 ** -(precision - 2);
      Object.assign(accessor, { min: min.map((m) => m - Math.abs(m) * slack), max: max.map((m) => m + Math.abs(m) * slack) });
    }
    return accessors.push(accessor) - 1;
  };
  const geometry = ({ attributes, indices, count }) => {
    const packed = Object.fromEntries(attributes.map((one) => [one.name, attribute(one, count)]));
    const wide = count > 65535, list = wide ? indices : Uint16Array.from(indices), stride = wide ? 4 : 2;
    const bufferView = encoded(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(list.buffer, list.byteOffset, list.byteLength), list.length, stride, 'TRIANGLES'), list.length, stride, 'TRIANGLES', null, ELEMENT_ARRAY_BUFFER);
    return { attributes: packed, indices: accessors.push({ bufferView, componentType: wide ? UINT : USHORT, count: list.length, type: 'SCALAR' }) - 1 };
  };
  const primitive = (part) => {
    const order = Uint32Array.from(part.indices);
    const [remap, count] = MeshoptEncoder.reorderMesh(order, true, false);
    const attributes = Object.entries(part.attributes).map(([name, { values, width }]) => {
      const out = new Float32Array(count * width);
      for (let v = 0; v < remap.length; v++) if (remap[v] !== UNUSED) out.set(values.subarray(v * width, v * width + width), remap[v] * width);
      return { name, values: out, width };
    });
    return geometry({ attributes, indices: order, count });
  };
  const keyTimes = (times) => {
    const list = Float32Array.from(times);
    const bufferView = encoded(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(list.buffer), list.length, 4, 'ATTRIBUTES'), list.length, 4, 'ATTRIBUTES', null);
    return accessors.push({ bufferView, componentType: FLOAT, count: list.length, type: 'SCALAR', ...bounds1(list) }) - 1;
  };
  const keyValues = (values, path, keyBits) => {
    if (path === 'rotation') {
      const count = values.length / 4, packed = MeshoptEncoder.encodeFilterQuat(Float32Array.from(values), count, 8, keyBits.rotation);
      const bufferView = encoded(MeshoptEncoder.encodeGltfBuffer(packed, count, 8, 'ATTRIBUTES'), count, 8, 'ATTRIBUTES', 'QUATERNION');
      return accessors.push({ bufferView, componentType: SHORT, normalized: true, count, type: 'VEC4' }) - 1;
    }
    const count = values.length / 3, list = Float32Array.from(values);
    const bufferView = encoded(MeshoptEncoder.encodeGltfBuffer(MeshoptEncoder.encodeFilterExp(list, count, 12, keyBits.translation, 'Separate'), count, 12, 'ATTRIBUTES'), count, 12, 'ATTRIBUTES', 'EXPONENTIAL');
    return accessors.push({ bufferView, componentType: FLOAT, count, type: 'VEC3' }) - 1;
  };
  return { view, geometry, primitive, keyTimes, keyValues, accessors, bufferViews, chunks, buffers:() => [{ byteLength: length() }, { byteLength: fallback, extensions: { [MESHOPT]: { fallback: true } } }], extensions: [MESHOPT, QUANTIZED] };
}

export async function glbOf(model, { packed = false, generator = 'studio' } = {}) {
  if (packed) await MeshoptEncoder.ready;
  const pack = packed ? meshoptPacker() : plainPacker();
  const used = [...new Set(model.parts.map((part) => part.material))].sort((a, b) => a - b);
  const slot = new Map(used.map((material, k) => [material, k]));
  const json = { asset: { version: '2.0', generator }, scene: 0, scenes: [{ name: model.name, nodes: [0] }], nodes: [{ name: model.name, mesh: 0 }] };
  const textures = textureWriter(json);
  json.materials = used.map((k) => textures.write(model.materials[k]));
  json.meshes = [{ name: model.name, primitives: model.parts.map((part) => ({ ...pack.primitive(part), material: slot.get(part.material) })) }];
  textures.finish(pack.view);
  Object.assign(json, { accessors: pack.accessors, bufferViews: pack.bufferViews, buffers: pack.buffers() });
  const extensions = new Set([...(json.extensionsUsed ?? []), ...pack.extensions]);
  const gather = (value) => {
    if (!value || typeof value !== 'object') return;
    for (const name of Object.keys(value.extensions ?? {})) extensions.add(name);
    Object.values(value).forEach(gather);
  };
  gather(json.materials);
  if (extensions.size) json.extensionsUsed = [...extensions];
  const required = [...pack.extensions, ...(extensions.has(WEBP) ? [WEBP] : [])];
  if (required.length) json.extensionsRequired = required;
  return writeGlb(json, pack.chunks);
}

export const triangleCount = (model) => model.parts.reduce((sum, part) => sum + part.indices.length / 3, 0);

export function modelBounds(model) {
  const all = model.parts.map((part) => bounds(part.attributes.POSITION.values));
  return { min: [0, 1, 2].map((k) => Math.min(...all.map((b) => b.min[k]))), max: [0, 1, 2].map((k) => Math.max(...all.map((b) => b.max[k]))) };
}
