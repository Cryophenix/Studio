import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonFiles, writeAtomic } from '../../tools/atomic.mjs';
import { PROJECT } from '../../config.mjs';
import { pictureMean } from '../../engine/models/pictureMean.js';
import { checkoutFile } from '../../tools/files.mjs';
import { decodePng } from '../../tools/png.mjs';
import { statPrint } from './inputs.mjs';
import { defaultJobs, runPool, serveJobs } from './pool.mjs';

const SELF = fileURLToPath(import.meta.url);
const ROLE = 'pictures';
const OUT = PROJECT.baked;
const FACTS = join(PROJECT.content, 'pictures.json');
const MODELS = join(OUT, 'models.json');
const LISTING = join(OUT, 'textures.json');
const MATERIALS = join(PROJECT.content, 'materials');
const GLB_JSON = 0x4e4f534a;
const PNG = 0x89504e47;
const OPAQUE = 128;
const PRINT = 20;
const COLOUR = 'colour', DATA = 'data';
const SLOTS = [['baseColorTexture', COLOUR, true], ['metallicRoughnessTexture', DATA, true], ['normalTexture', DATA], ['occlusionTexture', DATA], ['emissiveTexture', COLOUR]];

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

function readable(file) {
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
    for (const [picture, role] of [[`${set}.png`, COLOUR], [note.normal, DATA], [note.orm, DATA]]) if (picture && !roles.has(picture)) roles.set(picture, role);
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

async function measure({ source, role }) {
  const { width, height, pixels } = await rgbaOf(readFileSync(source));
  return { size: [width, height], mean: pictureMean(opaqueOf(pixels), role === COLOUR).map((v) => Number(v.toFixed(5))) };
}

export async function measurePictures(log = console.log, { threads = defaultJobs(), tidy = false } = {}) {
  const models = existsSync(MODELS) ? JSON.parse(readFileSync(MODELS, 'utf8')).models ?? {} : {}, roles = new Map();
  for (const { file } of Object.values(models)) for (const [image, role] of imageRoles(glbJson(join(OUT, file)))) if (!roles.has(image)) roles.set(image, role);
  const last = existsSync(LISTING) ? JSON.parse(readFileSync(LISTING, 'utf8')).materials ?? {} : {}, facts = existsSync(FACTS) ? JSON.parse(readFileSync(FACTS, 'utf8')) : {};
  const images = {}, materials = {}, jobs = new Map(), unread = [];
  const wanted = (key, source, role) => {
    if (!facts[key]) jobs.set(key, { source, role, key });
    return { key };
  };
  for (const [image, role] of roles) {
    if (image.endsWith('.webp')) unread.push(image);
    else images[image] = wanted(`image.${image.split('.')[1]}.${role}`, join(OUT, image), role);
  }
  for (const [picture, role] of materialRoles()) {
    const from = wholeOf(join(MATERIALS, picture));
    if (!from || !readable(from)) { unread.push(picture); continue; }
    const source = statPrint(from, last[picture]?.source);
    materials[picture] = { ...wanted(`material.${picture.slice(0, -4)}.${source.print.slice(0, PRINT)}.${role}`, from, role), source };
  }
  const failures = [], waiting = [...jobs.values()], made = await runPool(SELF, ROLE, waiting, Math.min(threads, waiting.length), measure);
  made.forEach(({ error, ...fact }, k) => {
    if (error) failures.push(`picture ${waiting[k].key}: ${error}`);
    else facts[waiting[k].key] = fact;
  });
  const used = new Set();
  for (const listing of [images, materials]) for (const [picture, { key, ...entry }] of Object.entries(listing)) {
    used.add(key);
    if (facts[key]) listing[picture] = { ...entry, ...facts[key] };
    else delete listing[picture];
  }
  const isWhole = tidy && !failures.length && !unread.length, listed = Object.keys(facts).filter((key) => !isWhole || used.has(key)).sort();
  const text = `{\n${listed.map((key) => `${JSON.stringify(key)}: ${JSON.stringify(facts[key])}`).join(',\n')}\n}\n`;
  if (listed.length && (!existsSync(FACTS) || readFileSync(FACTS, 'utf8') !== text)) writeAtomic(FACTS, text);
  writeAtomic(LISTING, JSON.stringify({ images, materials }));
  const count = Object.keys(images).length + Object.keys(materials).length;
  const said = `pictures: ${count} known, ${jobs.size} measured now${jobs.size ? ` (commit ${relative(PROJECT.root, FACTS).replaceAll('\\', '/')})` : ''}${unread.length ? `; not read, the Studio reads 8-bit PNG and JPEG: ${unread.join(', ')}` : ''}`;
  log(said);
  return { failures, said };
}

serveJobs(ROLE, measure);
