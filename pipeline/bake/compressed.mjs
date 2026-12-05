import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeAtomic } from '../../tools/atomic.mjs';
import { PROJECT } from '../../config.mjs';
import { defaultJobs } from './pool.mjs';

const SELF = fileURLToPath(import.meta.url);
const OUT = PROJECT.baked;
const MODELS = join(OUT, 'models.json');
const LISTING = join(OUT, 'textures.json');
const MOST = 1024;
const GLB_JSON = 0x4e4f534a;
const COMPRESSED = /^image\.[0-9a-f]+\.[cdn]\.ktx2$/;
const ROLES = {
  colour: { letter: 'c', options: { isUASTC: false, qualityLevel: 160, isPerceptual: true } },
  data: { letter: 'd', options: { isUASTC: false, qualityLevel: 160, isPerceptual: false } },
  normal: { letter: 'n', options: { isUASTC: false, qualityLevel: 200, isPerceptual: false, isNormalMap: true } },
};
const SLOTS = [['baseColorTexture', 'colour', true], ['metallicRoughnessTexture', 'data', true], ['normalTexture', 'normal'], ['occlusionTexture', 'data'], ['emissiveTexture', 'colour']];

const compressedFile = (image, role) => image.replace(/\.(jpg|png)$/, `.${ROLES[role].letter}.ktx2`);

function glbJson(file) {
  const bytes = readFileSync(file);
  if (bytes.readUInt32LE(16) !== GLB_JSON) throw new Error(`${file} has no JSON chunk first`);
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
}

function imageRoles(json) {
  const roles = new Map(), sourceOf = (texture) => texture.source ?? texture.extensions?.EXT_texture_webp?.source, uriOf = (slot) => json.images[sourceOf(json.textures[slot.index])].uri;
  for (const material of json.materials ?? []) {
    for (const [key, role, metal] of SLOTS) {
      const slot = metal ? material.pbrMetallicRoughness?.[key] : material[key];
      if (slot) roles.set(uriOf(slot), roles.get(uriOf(slot)) ?? role);
    }
  }
  return roles;
}

async function rgbaOf(bytes) {
  const { decodePng, fit } = await import('../../tools/png.mjs');
  let image;
  if (bytes[0] === 0x89) image = decodePng(Buffer.from(bytes));
  else {
    const { default: jpeg } = await import('jpeg-js');
    const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
    image = { width: decoded.width, height: decoded.height, pixels: decoded.data };
  }
  const count = image.width * image.height, channels = image.pixels.length / count;
  if (channels !== 4) {
    const pixels = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) pixels[i * 4 + c] = image.pixels[i * channels + Math.min(c, channels - 1)];
      pixels[i * 4 + 3] = channels === 2 ? image.pixels[i * 2 + 1] : 255;
    }
    image = { ...image, pixels };
  }
  const longest = Math.max(image.width, image.height);
  if (longest > MOST) image = fit(image, Math.max(1, Math.round((image.width * MOST) / longest)), Math.max(1, Math.round((image.height * MOST) / longest)));
  return { width: image.width, height: image.height, data: new Uint8Array(image.pixels) };
}

async function encode(bytes, role) {
  const { encodeToKTX2 } = await import('ktx2-encoder');
  return encodeToKTX2(new Uint8Array(bytes), { ...ROLES[role].options, generateMipmap: true, imageDecoder: rgbaOf });
}

function pool(jobs, size) {
  const results = [];
  let next = 0;
  const run = () => new Promise((done) => {
    const worker = new Worker(SELF, { workerData: { worker: true } });
    const take = () => {
      if (next >= jobs.length) { worker.terminate(); return done(); }
      worker.postMessage(jobs[next++]);
    };
    worker.on('message', (result) => { results.push(result); take(); });
    worker.on('error', (error) => { results.push({ error: error.message }); done(); });
    take();
  });
  return Promise.all(Array.from({ length: Math.min(size, jobs.length) }, run)).then(() => results);
}

export async function compressTextures(log = console.log, { threads = defaultJobs() } = {}) {
  const began = performance.now();
  try {
    await import('ktx2-encoder');
  } catch {
    rmSync(LISTING, { force: true });
    return { failures: [], said: 'textures: not compressed, ktx2-encoder is not installed (pnpm install)' };
  }
  const models = existsSync(MODELS) ? JSON.parse(readFileSync(MODELS, 'utf8')).models ?? {} : {};
  const roles = new Map();
  for (const { file } of Object.values(models)) {
    for (const [image, role] of imageRoles(glbJson(join(OUT, file)))) if (!roles.has(image)) roles.set(image, role);
  }
  const listing = {}, jobs = [], webp = [...roles.keys()].filter((image) => image.endsWith('.webp'));
  for (const image of webp) roles.delete(image);
  for (const [image, role] of roles) {
    const file = compressedFile(image, role);
    listing[image] = { file, role };
    if (!existsSync(join(OUT, file))) jobs.push({ image, role, file });
  }
  const failures = [];
  const results = await pool(jobs, threads);
  for (const { file, error } of results) if (error) failures.push(`texture ${file ?? ''}: ${error}`);
  for (const [image, entry] of Object.entries(listing)) {
    if (!existsSync(join(OUT, entry.file))) { delete listing[image]; continue; }
    entry.bytes = readFileSync(join(OUT, entry.file)).length;
  }
  const kept = new Set(Object.values(listing).map((entry) => entry.file));
  for (const name of readdirSync(OUT)) if (COMPRESSED.test(name) && !kept.has(name)) rmSync(join(OUT, name), { force: true });
  writeAtomic(LISTING, JSON.stringify({ version: createHash('sha1').update(JSON.stringify(listing)).digest('hex').slice(0, 12), images: listing }));
  const seconds = ((performance.now() - began) / 1000).toFixed(1);
  const said = `textures: ${Object.keys(listing).length} compressed, ${jobs.length} made now${webp.length ? `, ${webp.length} webp kept as webp` : ''}${failures.length ? `, ${failures.length} failed` : ''} (${seconds} s)`;
  log(said);
  return { failures, said };
}

if (!isMainThread && workerData?.worker) {
  for (const name of ['log', 'info', 'warn']) console[name] = () => {};
  parentPort.on('message', async ({ image, role, file }) => {
    try {
      writeAtomic(join(OUT, file), await encode(readFileSync(join(OUT, image)), role));
      parentPort.postMessage({ file });
    } catch (error) {
      parentPort.postMessage({ file, error: error.message });
    }
  });
} else if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  const { failures } = await compressTextures();
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exit(1);
}
