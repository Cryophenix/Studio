import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { writeAtomic } from './atomic.mjs';
import { flag, numberAs, oneOf, readCommand } from './cli.mjs';
import { MOST_ERROR, cut } from './cut.mjs';
import { decodePicture, lighten } from './lighten.mjs';
import { glbOf, nameOf, readModel, triangleCount } from '../pipeline/export/glb.mjs';

const UV = /^TEXCOORD_(\d+)$/;
const FIRST_ONLY = ['normalTexture', 'occlusionTexture', 'emissiveTexture'];
const METAL_ONLY = ['metallicRoughnessTexture'];

const BAKE_PROP = {
  name: 'bake prop',
  usage: `usage: node studio/bin/studio.mjs bake prop <model.glb> <out.glb> [--triangles <n>] [--error <share>] [--texture <px>] [--quality <q>] [--maps all|base|none] [--matte]
  one generated model to a light game-ready GLB: welded, cut, maps chosen, textures shrunk, geometry packed (EXT_meshopt_compression)`,
  flags: [
    flag('--triangles <n>', 'cuts the model to about that many triangles (default: not cut)', { as: numberAs('takes a whole number of triangles, at least 4', (n) => Number.isInteger(n) && n >= 4) }),
    flag('--error <share>', `the most the cut may move the surface, as a share of the model's size (default ${MOST_ERROR}); alone, cuts as far as it allows`, { as: numberAs('takes a number from 0 to 1', (n) => n > 0 && n <= 1) }),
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
  if (maps === 'none') {
    delete pbr.baseColorTexture;
    if (out.extensions) out.extensions = Object.fromEntries(Object.entries(out.extensions).map(([name, value]) => [name, Object.fromEntries(Object.entries(value).filter(([key]) => !/Texture$/.test(key)))]));
  }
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

const imagesOf = (materials) => {
  const found = new Set();
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    if (value.picture) found.add(value.picture.image);
    Object.values(value).forEach(walk);
  };
  materials.forEach(walk);
  return [...found];
};

async function bakeProp(input, output, { triangles, error, texture, quality, maps, matte }) {
  const scratch = join(tmpdir(), `bake-prop-${process.pid}`);
  const name = nameOf(basename(output, extname(output)));
  let model;
  try {
    const { before } = await cut(input, `${scratch}-cut.glb`, { triangles: triangles ?? (error ? 0 : Infinity), error });
    if (maps !== 'none') await lighten(`${scratch}-cut.glb`, `${scratch}-light.glb`, texture, { quality, opaqueAsJpeg: true });
    model = { ...readModel(maps === 'none' ? `${scratch}-cut.glb` : `${scratch}-light.glb`), name, before };
  } finally {
    rmSync(`${scratch}-cut.glb`, { force: true });
    rmSync(`${scratch}-light.glb`, { force: true });
  }
  const materials = model.materials.map((material) => withMaps(material, maps, matte));
  const parts = maps === 'none' ? model.parts : model.parts.map((part) => pruned(part, materials[part.material]));
  const baked = { ...model, materials, parts };
  const bytes = await glbOf(baked, { packed: true, generator: 'studio bake prop' });
  writeAtomic(output, bytes);
  const images = imagesOf(materials.filter((_, k) => parts.some((part) => part.material === k)));
  const sizes = await Promise.all(images.map(async (image) => {
    const { width, height } = await decodePicture(Buffer.from(image.bytes));
    return `${width}x${height} ${image.mimeType.slice(6)}`;
  }));
  console.log(`${basename(output)}  ${triangleCount(baked)} triangles (${model.before} before)  ${images.length ? `textures ${sizes.join(', ')}` : 'no texture'}  ${(bytes.length / 1e3).toFixed(1)} kB`);
}

const options = readCommand(BAKE_PROP);
try {
  await bakeProp(resolve(options.args[0]), resolve(options.args[1]), options);
} catch (error) {
  console.error(`bake prop: ${error.message}`);
  process.exitCode = 1;
}
