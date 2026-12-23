import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readJsonFiles, writeAtomic } from '../../tools/atomic.mjs';
import { PROJECT } from '../../config.mjs';
import { pictureMean } from '../../engine/models/pictureMean.js';
import { checkoutFile } from '../../tools/files.mjs';
import { contentPrint, packageFile, statPrint } from './inputs.mjs';
import { defaultJobs } from './pool.mjs';

const SELF = fileURLToPath(import.meta.url);
const OUT = PROJECT.baked;
const MODELS = join(OUT, 'models.json');
const LISTING = join(OUT, 'textures.json');
const MOST = 1024;
const GLB_JSON = 0x4e4f534a;
const MATERIALS = join(PROJECT.content, 'materials');
const COMPRESSED = /^(image|material)\.[^/]+\.ktx2$/;
const PNG = 0x89504e47;
const RAW = 0;
const BLOCK = 4;
const MOST_TEXELS = 12 * 1024 * 1024;
const LEAST_ROOM = 64 * 1024;
const ENCODER = {
  setStatusOutput: false, setDebug: false, setCreateKTX2File: true,
  setUASTC: true, setPackUASTCFlags: 1, setKTX2UASTCSupercompression: true,
  setMipGen: true, setMipFilter: 'box', setMipWrapping: true,
};
const curveOf = (srgb) => ({ setPerceptual: srgb, setKTX2AndBasisSRGBTransferFunc: srgb, setMipSRGB: srgb });
const ROLES = {
  colour: { letter: 'c', options: { ...curveOf(true), setMipRenormalize: false } },
  data: { letter: 'd', options: { ...curveOf(false), setMipRenormalize: false } },
  normal: { letter: 'n', options: { ...curveOf(false), setMipRenormalize: true } },
};
const SLOTS = [['baseColorTexture', 'colour', true], ['metallicRoughnessTexture', 'data', true], ['normalTexture', 'normal'], ['occlusionTexture', 'data'], ['emissiveTexture', 'colour']];

const settingsPrint = () => createHash('sha1').update(JSON.stringify([MOST, ENCODER, ROLES, contentPrint(packageFile('ktx2-encoder'))])).digest('hex').slice(0, 8);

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

function pngEncodable(file) {
  const head = Buffer.alloc(29), fd = openSync(file, 'r');
  try {
    readSync(fd, head, 0, head.length, 0);
  } finally {
    closeSync(fd);
  }
  const width = head.readUInt32BE(16), height = head.readUInt32BE(20), [depth, , , , interlaced] = head.subarray(24);
  return head.readUInt32BE(0) === PNG && depth === 8 && !interlaced && width % BLOCK === 0 && height % BLOCK === 0 && width * height <= MOST_TEXELS;
}

function setPicture(name) {
  try {
    return checkoutFile(relative(PROJECT.root, join(MATERIALS, name)));
  } catch {
    return null;
  }
}

function materialRoles() {
  const roles = new Map();
  if (!existsSync(MATERIALS)) return roles;
  const { read } = readJsonFiles(MATERIALS, readdirSync(MATERIALS).filter((name) => name.endsWith('.json')).sort());
  for (const [set, note] of Object.entries(read)) {
    for (const [picture, role] of [[`${set}.png`, 'colour'], [note.normal, 'normal'], [note.orm, 'data']]) if (picture && !roles.has(picture)) roles.set(picture, role);
  }
  return roles;
}

async function rgbaOf(bytes, most) {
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
  if (longest > most) image = fit(image, Math.max(1, Math.round((image.width * most) / longest)), Math.max(1, Math.round((image.height * most) / longest)));
  return { width: image.width, height: image.height, pixels: new Uint8Array(image.pixels) };
}

let basis = null;
async function encode({ width, height, pixels }, role) {
  basis ??= import('ktx2-encoder').then(({ NodeBasisEncoder }) => new NodeBasisEncoder().init());
  const encoder = new (await basis).BasisEncoder();
  try {
    for (const [name, value] of Object.entries({ ...ENCODER, ...ROLES[role].options })) encoder[name](value);
    encoder.setSliceSourceImage(0, pixels, width, height, RAW);
    const out = new Uint8Array(width * height * 2 + LEAST_ROOM), length = encoder.encode(out);
    if (!length) throw new Error(`a ${width}x${height} picture did not encode`);
    return out.subarray(0, length);
  } finally {
    encoder.delete();
  }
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
  const settings = settingsPrint(), fileOf = (kind, print, role) => `${kind}.${print}.${ROLES[role].letter}.${settings}.ktx2`;
  const last = existsSync(LISTING) ? JSON.parse(readFileSync(LISTING, 'utf8')).materials ?? {} : {};
  const means = new Map(Object.values(last).map(({ file, mean }) => [file, mean]));
  const images = {}, materials = {}, jobs = new Map(), asPng = [], webp = [...roles.keys()].filter((image) => image.endsWith('.webp'));
  for (const image of webp) roles.delete(image);
  for (const [image, role] of roles) {
    const file = fileOf('image', image.split('.')[1], role);
    images[image] = { file, role };
    if (!existsSync(join(OUT, file))) jobs.set(file, { source: join(OUT, image), role, file, most: MOST });
  }
  for (const [picture, role] of materialRoles()) {
    const from = setPicture(picture);
    if (!from || !pngEncodable(from)) { asPng.push(picture); continue; }
    const source = statPrint(from, last[picture]?.source), file = fileOf('material', source.print.slice(0, 20), role);
    materials[picture] = { file, role, source };
    if (!existsSync(join(OUT, file)) || !means.has(file)) jobs.set(file, { source: from, role, file, most: Infinity });
  }
  const failures = [];
  const results = await pool([...jobs.values()], threads);
  for (const { file, error, mean } of results) {
    if (error) failures.push(`texture ${file ?? ''}: ${error}`);
    else means.set(file, mean);
  }
  for (const entry of Object.values(materials)) entry.mean = means.get(entry.file);
  for (const listing of [images, materials]) {
    for (const [picture, entry] of Object.entries(listing)) {
      if (existsSync(join(OUT, entry.file)) && (listing === images || entry.mean)) entry.bytes = statSync(join(OUT, entry.file)).size;
      else delete listing[picture];
    }
  }
  const kept = new Set([...Object.values(images), ...Object.values(materials)].map((entry) => entry.file));
  for (const name of readdirSync(OUT)) if (COMPRESSED.test(name) && !kept.has(name)) rmSync(join(OUT, name), { force: true });
  writeAtomic(LISTING, JSON.stringify({ version: createHash('sha1').update(JSON.stringify([images, materials])).digest('hex').slice(0, 12), images, materials }));
  const seconds = ((performance.now() - began) / 1000).toFixed(1), ofSets = Object.keys(materials).length;
  const said = `textures: ${Object.keys(images).length + ofSets} compressed${ofSets ? ` (${ofSets} of material sets)` : ''}, ${jobs.size} made now${webp.length ? `, ${webp.length} webp kept as webp` : ''}${asPng.length ? `, ${asPng.length} of material sets not compressed (${asPng.join(', ')}: missing, or not an 8-bit PNG with sides in fours)` : ''}${failures.length ? `, ${failures.length} failed` : ''} (${seconds} s)`;
  log(said);
  return { failures, said };
}

if (!isMainThread && workerData?.worker) {
  for (const name of ['log', 'info', 'warn']) console[name] = () => {};
  parentPort.on('message', async ({ source, role, file, most }) => {
    try {
      const picture = await rgbaOf(readFileSync(source), most);
      if (!existsSync(join(OUT, file))) writeAtomic(join(OUT, file), await encode(picture, role));
      parentPort.postMessage({ file, mean: pictureMean(picture.pixels, role === 'colour') });
    } catch (error) {
      parentPort.postMessage({ file, error: error.message });
    }
  });
} else if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  const { failures } = await compressTextures();
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exit(1);
}
