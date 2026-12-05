import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer';
import { meshoptPacker, openGlb, writeGlb } from './glb.mjs';
import { modelOf, writeModel } from '../rig/gltf.js';
import { checkRig } from '../rig/check.js';
import { lighten } from '../../tools/lighten.mjs';
import { valueAt } from '../motion/clips.js';
import { characterOf, findClip, framesOn, poseGap } from '../motion/pose.js';

const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const MESHOPT = 'EXT_meshopt_compression';
const QUANTIZED = 'KHR_mesh_quantization';
export const KEY_BITS = { rotation: 12, translation: 16 };

function resampled(animation, rate) {
  const length = Math.max(...animation.channels.map((channel) => channel.times.at(-1)));
  const frames = Math.max(1, Math.round(length * rate));
  const times = Float32Array.from({ length: frames + 1 }, (_, k) => Math.min(length, k / rate));
  return {
    name: animation.name,
    channels: animation.channels.map((channel) => {
      const width = channel.path === 'rotation' ? 4 : 3, values = new Float32Array(times.length * width);
      times.forEach((t, k) => values.set(valueAt(channel, width, t), k * width));
      return { ...channel, times, values };
    }),
  };
}

const bytesOf = (chunks) => chunks.reduce((sum, chunk) => sum + chunk.length, 0);

function packed(model, keyBits) {
  const pack = meshoptPacker();
  const meshes = model.meshes.map((mesh) => {
    if (mesh.primitives.some((primitive) => primitive.targets)) throw new Error(`mesh ${mesh.name ?? ''} has morph targets, which the packer does not carry`);
    return {
      ...mesh,
      primitives: mesh.primitives.map((primitive) => {
        const attributes = Object.entries(primitive.attributes).map(([name, entry]) => ({ name, values: entry.values, width: SIZES[entry.type] }));
        const count = attributes[0].values.length / attributes[0].width;
        const indices = primitive.indices ? Uint32Array.from(primitive.indices.values) : Uint32Array.from({ length: count }, (_, k) => k);
        const { attributes: written, indices: list } = pack.geometry({ attributes, indices, count });
        return { ...primitive, attributes: written, indices: list };
      }),
    };
  });
  const skins = model.skins.map((skin) => {
    const matrices = Float32Array.from(skin.inverseBindMatrices.values);
    return { ...skin, inverseBindMatrices: pack.accessors.push({ bufferView: pack.view(matrices), componentType: 5126, count: matrices.length / 16, type: 'MAT4' }) - 1 };
  });
  const geometry = bytesOf(pack.chunks);
  const animations = model.animations.map((animation) => {
    const samplers = [], times = new Map();
    const channels = animation.channels.map((channel) => {
      const key = channel.times;
      if (!times.has(key)) times.set(key, pack.keyTimes(channel.times));
      samplers.push({ input: times.get(key), output: pack.keyValues(channel.values, channel.path, keyBits), interpolation: 'LINEAR' });
      return { sampler: samplers.length - 1, target: { node: channel.node, path: channel.path } };
    });
    return { name: animation.name, channels, samplers };
  });
  const animation = bytesOf(pack.chunks) - geometry;
  const images = (model.images ?? []).map(({ bytes, ...rest }) => (bytes ? { ...rest, bufferView: pack.view(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)) } : rest));
  const textures = bytesOf(pack.chunks) - geometry - animation;
  const used = [...new Set([...(model.extensionsUsed ?? []).filter((name) => name !== MESHOPT && name !== QUANTIZED), MESHOPT, QUANTIZED])];
  const json = {
    asset: { version: '2.0', generator: 'studio export unit' },
    extensionsUsed: used,
    extensionsRequired: [...new Set([...(model.extensionsRequired ?? []).filter((name) => name !== MESHOPT && name !== QUANTIZED), MESHOPT, QUANTIZED])],
    scene: 0,
    scenes: [{ nodes: model.roots }],
    nodes: model.nodes,
    meshes,
    ...(skins.length && { skins }),
    ...(animations.length && { animations }),
    ...(model.materials?.length && { materials: model.materials }),
    ...(model.textures?.length && { textures: model.textures }),
    ...(images.length && { images }),
    ...(model.samplers?.length && { samplers: model.samplers }),
    accessors: pack.accessors,
    bufferViews: pack.bufferViews,
    buffers: pack.buffers(),
  };
  const glb = writeGlb(json, pack.chunks);
  return { glb, parts: { geometry, animation, textures, json: glb.length - bytesOf(pack.chunks) } };
}

function clipError(source, out, names) {
  const from = characterOf(source), to = characterOf(out);
  return names.map((name) => {
    const a = framesOn(from, findClip(from, name), from), b = framesOn(to, findClip(to, name), from);
    let most = 0;
    for (let k = 0; k < Math.min(a.length, b.length); k++) most = Math.max(most, poseGap(from, a[k], b[k]));
    return { clip: name, frames: [a.length, b.length], gap: most };
  });
}

export async function packUnit(file, { clips, rate = 30, maxTexture = 1024, keyBits = KEY_BITS, out }) {
  await MeshoptEncoder.ready;
  const model = modelOf(openGlb(file));
  const names = clips ?? model.animations.map((animation) => animation.name);
  const missing = names.filter((name) => !model.animations.some((animation) => animation.name === name));
  if (missing.length) throw new Error(`no clip ${missing.join(', ')} in the file: ${model.animations.map((animation) => animation.name).join(', ')}`);
  model.animations = model.animations.filter((animation) => names.includes(animation.name)).map((animation) => resampled(animation, rate));
  const scratch = mkdtempSync(join(tmpdir(), 'studio-unit-'));
  let parts;
  try {
    const plain = join(scratch, 'plain.glb'), light = join(scratch, 'light.glb');
    writeModel(plain, model);
    await lighten(plain, light, maxTexture);
    const made = packed(modelOf(openGlb(light)), keyBits);
    writeFileSync(out, made.glb);
    parts = made.parts;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const { faults } = checkRig(openGlb(out));
  return { bytes: { before: statSync(file).size, after: statSync(out).size, ...parts }, faults, clips: clipError(file, out, names) };
}
