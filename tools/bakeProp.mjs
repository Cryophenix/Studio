import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import jpeg from 'jpeg-js';
import { writeAtomic } from './atomic.mjs';
import { flag, numberAs, oneOf, readCommand } from './cli.mjs';
import { cut } from './cut.mjs';
import { decodePicture } from './lighten.mjs';
import { encodePng, fit } from './png.mjs';
import { glbOf, nameOf, readModel, triangleCount, weld } from '../export/glb.mjs';

const UV = /^TEXCOORD_(\d+)$/;
const FIRST_ONLY = ['normalTexture', 'occlusionTexture', 'emissiveTexture'];
const METAL_ONLY = ['metallicRoughnessTexture'];

const BAKE_PROP = {
  name: 'bake prop',
  usage: `usage: node studio/bin/studio.mjs bake prop <model.glb> <out.glb> [--triangles <n>] [--texture <px>] [--quality <q>] [--maps all|base|none] [--matte]
  one generated model to a light game-ready GLB: welded, cut, maps chosen, textures shrunk, geometry packed (EXT_meshopt_compression)`,
  flags: [
    flag('--triangles <n>', 'cuts the model to about that many triangles (default: not cut)', { as: numberAs('takes a whole number of triangles, at least 4', (n) => Number.isInteger(n) && n >= 4) }),
    flag('--texture <px>', 'longest side of every texture', { default: '1024', as: numberAs('takes pixels, at least 1', (n) => Number.isInteger(n) && n >= 1) }),
    flag('--quality <q>', 'JPEG quality of opaque textures, 1 to 100', { default: '75', as: numberAs('takes 1 to 100', (n) => n >= 1 && n <= 100) }),
    flag('--maps <which>', 'all keeps every texture; base keeps only the colour; none keeps no texture', { default: 'all', as: oneOf('all', 'base', 'none') }),
    flag('--matte', 'sets every metal factor to 0'),
  ],
  check: (options) => {
    if (options.args.length !== 2) throw new Error('give the model and the output file');
    return options;
  },
};

function withMaps(material, maps, matte) {
  const pbr = { ...material.pbrMetallicRoughness };
  const { KHR_materials_volume: volume, ...extensions } = material.extensions ?? {};
  const out = { ...material, ...(volume && { extensions: extensions.KHR_materials_transmission ? material.extensions : extensions }) };
  if (maps !== 'all') {
    for (const key of FIRST_ONLY) delete out[key];
    for (const key of METAL_ONLY) delete pbr[key];
  }
  if (maps === 'none') delete pbr.baseColorTexture;
  if (matte) pbr.metallicFactor = 0;
  if (out.extensions && !Object.keys(out.extensions).length) delete out.extensions;
  return { ...out, pbrMetallicRoughness: pbr };
}

function usedSets(material) {
  const sets = new Set();
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    if (value.picture) sets.add(value.texCoord ?? 0);
    Object.values(value).forEach(walk);
  };
  walk(material);
  return sets;
}

function pruned(part, material) {
  const sets = usedSets(material);
  const attributes = Object.fromEntries(Object.entries(part.attributes).filter(([name]) => {
    if (name === 'TANGENT') return Boolean(material.normalTexture);
    const set = UV.exec(name)?.[1];
    return set === undefined || sets.has(Number(set));
  }));
  return { ...part, attributes };
}

async function shrunk(image, most, quality) {
  const picture = await decodePicture(Buffer.from(image.bytes));
  const scale = Math.min(1, most / Math.max(picture.width, picture.height));
  const small = scale < 1 ? fit(picture, Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale))) : picture;
  const opaque = small.pixels.every((value, k) => k % 4 !== 3 || value === 255);
  if (!opaque) return { ...image, bytes: encodePng(small), mimeType: 'image/png', width: small.width, height: small.height };
  const bytes = Buffer.from(jpeg.encode({ width: small.width, height: small.height, data: Buffer.from(small.pixels) }, quality).data);
  return { ...image, bytes, mimeType: 'image/jpeg', width: small.width, height: small.height };
}

async function withTextures(materials, most, quality) {
  const done = new Map();
  const walk = async (value) => {
    if (Array.isArray(value)) return Promise.all(value.map(walk));
    if (!value || typeof value !== 'object') return value;
    if (value.picture) {
      const { image } = value.picture;
      if (!done.has(image)) done.set(image, shrunk(image, most, quality));
      return { ...value, picture: { ...value.picture, image: await done.get(image) } };
    }
    return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, inner]) => [key, await walk(inner)])));
  };
  const out = await Promise.all(materials.map(walk));
  return { materials: out, images: await Promise.all(done.values()) };
}

async function bakeProp(input, output, { triangles: wanted, texture, quality, maps, matte }) {
  const source = readModel(input);
  const before = triangleCount(source);
  const name = nameOf(basename(output, extname(output)));
  const welded = { ...source, name, parts: source.parts.map(weld) };
  const scratch = join(tmpdir(), `bake-prop-${process.pid}`);
  let model = welded;
  if (wanted && wanted < before) {
    try {
      writeAtomic(`${scratch}-welded.glb`, await glbOf(welded));
      await cut(`${scratch}-welded.glb`, `${scratch}-cut.glb`, wanted);
      model = { ...readModel(`${scratch}-cut.glb`), name };
    } finally {
      rmSync(`${scratch}-welded.glb`, { force: true });
      rmSync(`${scratch}-cut.glb`, { force: true });
    }
  }
  const chosen = model.materials.map((material) => withMaps(material, maps, matte));
  const { materials, images } = await withTextures(chosen, texture, quality);
  const parts = maps === 'none' ? model.parts : model.parts.map((part) => pruned(part, materials[part.material]));
  const baked = { ...model, materials, parts };
  const bytes = await glbOf(baked, { packed: true, generator: 'studio bake prop' });
  writeAtomic(output, bytes);
  const sizes = images.map(({ width, height, mimeType }) => `${width}x${height} ${mimeType.slice(6)}`);
  console.log(`${basename(output)}  ${triangleCount(baked)} triangles (${before} before)  ${images.length ? `textures ${sizes.join(', ')}` : 'no texture'}  ${(bytes.length / 1e3).toFixed(1)} kB`);
}

const options = readCommand(BAKE_PROP);
try {
  await bakeProp(resolve(options.args[0]), resolve(options.args[1]), options);
} catch (error) {
  console.error(`bake prop: ${error.message}`);
  process.exitCode = 1;
}
