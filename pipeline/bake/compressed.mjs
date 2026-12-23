import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonFiles, writeAtomic } from '../../tools/atomic.mjs';
import { PROJECT } from '../../config.mjs';
import { pictureMean } from '../../engine/models/pictureMean.js';
import { PICTURE_SHAPES } from '../../engine/world/format.js';
import { checkoutFile } from '../../tools/files.mjs';
import { decodePng, fit } from '../../tools/png.mjs';
import { contentPrint, packageFile, statPrint } from './inputs.mjs';
import { defaultJobs, runPool, serveJobs } from './pool.mjs';

const SELF = fileURLToPath(import.meta.url);
const ROLE = 'textures';
const OUT = PROJECT.baked;
const STORE = join(PROJECT.content, 'compressed');
const FACTS = join(STORE, 'pictures.json');
const MODELS = join(OUT, 'models.json');
const LISTING = join(OUT, 'textures.json');
const MATERIALS = join(PROJECT.content, 'materials');
const COMPRESSED = /^(image|material)\.[^/]+\.ktx2$/;
const GLB_JSON = 0x4e4f534a;
const PNG = 0x89504e47;
const RAW = 0;
const RGBA = 13;
const SMALL = 128;
const WIDE_FROM = 1536;
const OPAQUE = 128;
const LEAST_ROOM = 64 * 1024;
const ENCODER = {
  setStatusOutput: false, setDebug: false, setCreateKTX2File: true,
  setMipGen: true, setMipFilter: 'box', setMipWrapping: true,
};
const PACKED = { setUASTC: false, setQualityLevel: 230, setETC1SCompressionLevel: 1 };
const FINE = { setUASTC: true, setPackUASTCFlags: 1, setKTX2UASTCSupercompression: true, setRDOUASTC: true, setRDOUASTCQualityScalar: 1 };
const FAITHFUL = 36;
const curveOf = (srgb) => ({ setPerceptual: srgb, setKTX2AndBasisSRGBTransferFunc: srgb, setMipSRGB: srgb });
const ROLES = {
  colour: { letter: 'c', forms: [PACKED, FINE], options: { ...curveOf(true), setMipRenormalize: false } },
  data: { letter: 'd', forms: [FINE], options: { ...curveOf(false), setMipRenormalize: false } },
  normal: { letter: 'n', forms: [FINE], options: { ...curveOf(false), setMipRenormalize: true } },
};
const SLOTS = [['baseColorTexture', 'colour', true], ['metallicRoughnessTexture', 'data', true], ['normalTexture', 'normal'], ['occlusionTexture', 'data'], ['emissiveTexture', 'colour']];

const settingsPrint = () => createHash('sha1').update(JSON.stringify([PICTURE_SHAPES, SMALL, WIDE_FROM, FAITHFUL, ENCODER, ROLES, contentPrint(packageFile('ktx2-encoder'))])).digest('hex').slice(0, 8);
const shapeOf = (width) => (width >= WIDE_FROM ? 1 : 0);
const filesOf = (stem) => ({ file: `${stem}.ktx2`, small: `${stem}.small.ktx2` });

function glbJson(file) {
  const handle = openSync(file, 'r'), head = Buffer.alloc(20);
  try {
    readSync(handle, head, 0, head.length, 0);
    if (head.readUInt32LE(16) !== GLB_JSON) throw new Error(`${file} has no JSON chunk first`);
    const text = Buffer.alloc(head.readUInt32LE(12));
    readSync(handle, text, 0, text.length, head.length);
    return JSON.parse(text.toString('utf8'));
  } finally {
    closeSync(handle);
  }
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
  const [depth, , , , interlaced] = head.subarray(24);
  return head.readUInt32BE(0) === PNG && depth === 8 && !interlaced;
}

function wholeOf(file) {
  try {
    return checkoutFile(relative(PROJECT.root, file));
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

async function rgbaOf(bytes) {
  let image;
  if (bytes[0] === 0x89) image = decodePng(Buffer.from(bytes));
  else {
    const { default: jpeg } = await import('jpeg-js');
    const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
    image = { width: decoded.width, height: decoded.height, pixels: decoded.data };
  }
  const count = image.width * image.height, channels = image.pixels.length / count;
  if (channels === 4) return image;
  const pixels = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) pixels[i * 4 + c] = image.pixels[i * channels + Math.min(c, channels - 1)];
    pixels[i * 4 + 3] = channels === 2 ? image.pixels[i * 2 + 1] : 255;
  }
  return { ...image, pixels };
}

function opaqueOf(pixels) {
  const kept = new Uint8Array(pixels.length);
  let at = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < OPAQUE) continue;
    for (let c = 0; c < 4; c++) kept[at + c] = pixels[i + c];
    at += 4;
  }
  return at ? kept.subarray(0, at) : pixels;
}

let basis = null;
async function encoded({ width, height, pixels }, role, form) {
  basis ??= import('ktx2-encoder').then(({ NodeBasisEncoder }) => new NodeBasisEncoder().init());
  const encoder = new (await basis).BasisEncoder();
  try {
    for (const [name, value] of Object.entries({ ...ENCODER, ...ROLES[role].options, ...form })) encoder[name](value);
    encoder.setSliceSourceImage(0, pixels, width, height, RAW);
    const out = new Uint8Array(width * height * 2 + LEAST_ROOM), length = encoder.encode(out);
    if (!length) throw new Error(`a ${width}x${height} picture did not encode`);
    return out.slice(0, length);
  } finally {
    encoder.delete();
  }
}

async function likeness(bytes, { pixels }) {
  const file = new (await basis).KTX2File(bytes);
  try {
    if (!file.startTranscoding()) return 0;
    const back = new Uint8Array(file.getImageTranscodedSizeInBytes(0, 0, 0, RGBA));
    file.transcodeImage(back, 0, 0, 0, RGBA, 0, -1, -1);
    let sum = 0;
    for (let i = 0; i < pixels.length; i++) sum += (back[i] - pixels[i]) ** 2;
    // the peak signal to noise ratio, in decibels
    return 10 * Math.log10(255 ** 2 / Math.max(sum / pixels.length, 1e-9));
  } finally {
    file.close();
    file.delete();
  }
}

async function compress({ source, role, stem }) {
  const picture = await rgbaOf(readFileSync(source)), [width, height] = PICTURE_SHAPES[shapeOf(picture.width)], { file, small } = filesOf(stem);
  const large = fit(picture, width, height), { forms } = ROLES[role];
  let form = forms[0], bytes = await encoded(large, role, form);
  if (forms.length > 1 && (await likeness(bytes, large)) < FAITHFUL) {
    form = forms[1];
    bytes = await encoded(large, role, form);
  }
  writeAtomic(join(STORE, file), bytes);
  writeAtomic(join(STORE, small), await encoded(fit(large, (width * SMALL) / height, SMALL), role, form));
  return { size: [picture.width, picture.height], mean: pictureMean(opaqueOf(picture.pixels), role === 'colour').map((v) => Number(v.toFixed(5))) };
}

export async function compressTextures(log = console.log, { threads = defaultJobs(), tidy = false } = {}) {
  const began = performance.now();
  try {
    await import('ktx2-encoder');
  } catch {
    rmSync(LISTING, { force: true });
    return { failures: [], said: 'textures: not compressed, ktx2-encoder is not installed (pnpm install)' };
  }
  const models = existsSync(MODELS) ? JSON.parse(readFileSync(MODELS, 'utf8')).models ?? {} : {}, roles = new Map();
  for (const { file } of Object.values(models)) for (const [image, role] of imageRoles(glbJson(join(OUT, file)))) if (!roles.has(image)) roles.set(image, role);
  const settings = settingsPrint(), last = existsSync(LISTING) ? JSON.parse(readFileSync(LISTING, 'utf8')).materials ?? {} : {}, facts = existsSync(FACTS) ? JSON.parse(readFileSync(FACTS, 'utf8')) : {};
  const images = {}, materials = {}, jobs = new Map(), asPng = [], webp = [...roles.keys()].filter((image) => image.endsWith('.webp'));
  const wanted = (stem, source, role) => {
    if (!facts[stem] || Object.values(filesOf(stem)).some((file) => !existsSync(join(OUT, file)) && !wholeOf(join(STORE, file)))) jobs.set(stem, { source, role, stem });
    return { stem, role };
  };
  for (const [image, role] of roles) if (!image.endsWith('.webp')) images[image] = wanted(`image.${image.split('.')[1]}.${ROLES[role].letter}.${settings}`, join(OUT, image), role);
  for (const [picture, role] of materialRoles()) {
    const from = wholeOf(join(MATERIALS, picture));
    if (!from || !pngEncodable(from)) { asPng.push(picture); continue; }
    const source = statPrint(from, last[picture]?.source);
    materials[picture] = { ...wanted(`material.${picture.slice(0, -4)}.${source.print.slice(0, 20)}.${ROLES[role].letter}.${settings}`, from, role), source };
  }
  mkdirSync(STORE, { recursive: true });
  const failures = [], waiting = [...jobs.values()], made = await runPool(SELF, ROLE, waiting, Math.min(threads, waiting.length), compress);
  made.forEach(({ error, ...fact }, k) => {
    if (error) failures.push(`texture ${waiting[k].stem}: ${error}`);
    else facts[waiting[k].stem] = fact;
  });
  for (const listing of [images, materials]) for (const [picture, { stem, ...entry }] of Object.entries(listing)) {
    const files = filesOf(stem);
    for (const file of Object.values(files)) if (facts[stem] && !existsSync(join(OUT, file))) {
      const held = wholeOf(join(STORE, file));
      if (held) copyFileSync(held, join(OUT, file));
    }
    if (facts[stem] && Object.values(files).every((file) => existsSync(join(OUT, file)))) listing[picture] = { ...files, smallHeight: SMALL, ...entry, ...facts[stem], shape: shapeOf(facts[stem].size[0]), bytes: statSync(join(OUT, files.file)).size };
    else delete listing[picture];
  }
  const entries = [...Object.values(images), ...Object.values(materials)], kept = new Set(entries.flatMap(({ file, small }) => [file, small])), stems = new Set(entries.map(({ file }) => file.slice(0, -'.ktx2'.length)));
  const isOld = (name) => COMPRESSED.test(name) && !kept.has(name);
  for (const name of readdirSync(OUT).filter(isOld)) rmSync(join(OUT, name), { force: true });
  const isWhole = tidy && !failures.length && !asPng.length;
  if (isWhole) for (const name of readdirSync(STORE).filter(isOld)) rmSync(join(STORE, name), { force: true });
  const listed = Object.keys(facts).filter((stem) => !isWhole || stems.has(stem)).sort(), text = `{\n${listed.map((stem) => `${JSON.stringify(stem)}: ${JSON.stringify(facts[stem])}`).join(',\n')}\n}\n`;
  if (!existsSync(FACTS) || readFileSync(FACTS, 'utf8') !== text) writeAtomic(FACTS, text);
  writeAtomic(LISTING, JSON.stringify({ version: createHash('sha1').update(JSON.stringify([images, materials])).digest('hex').slice(0, 12), images, materials }));
  const seconds = ((performance.now() - began) / 1000).toFixed(1), ofSets = Object.keys(materials).length;
  const said = `textures: ${Object.keys(images).length + ofSets} compressed${ofSets ? ` (${ofSets} of material sets)` : ''}, ${jobs.size} made now${jobs.size ? ` (commit ${relative(PROJECT.root, STORE).replaceAll('\\', '/')})` : ''}${webp.length ? `, ${webp.length} webp kept as webp` : ''}${asPng.length ? `, ${asPng.length} of material sets not compressed (${asPng.join(', ')}: missing, or not an 8-bit PNG)` : ''}${failures.length ? `, ${failures.length} failed` : ''} (${seconds} s)`;
  log(said);
  return { failures, said };
}

if (!serveJobs(ROLE, compress) && process.argv[1] && resolve(process.argv[1]) === SELF) {
  const { failures } = await compressTextures();
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exit(1);
}
