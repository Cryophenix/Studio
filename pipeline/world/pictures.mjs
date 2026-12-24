import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import jpeg from 'jpeg-js';
import { PROJECT } from '../../config.mjs';
import { PICTURE_SHAPES } from '../../engine/world/format.js';
import { writeAtomic } from '../../tools/atomic.mjs';
import { checkoutFile } from '../../tools/files.mjs';
import { decodePng, encodePng, fit } from '../../tools/png.mjs';
import { runPool, serveJobs } from '../bake/pool.mjs';
import { openStore } from './store.mjs';

const ROLE = 'world-picture';
const STORE = join(PROJECT.content, 'pictures');
const HEIGHTS = [128, 512, 1024];
const QUALITY = { colour: 86, normal: 88, orm: 82 };
const WIDE = Math.SQRT2;
const MOST_MB = 1024;
const CLEAR = 8;
const SETTINGS_PRINT = 6;
export const STEM_PRINT = 16;
const MADE = createHash('sha1').update(JSON.stringify([HEIGHTS, QUALITY, PICTURE_SHAPES, CLEAR])).digest('hex').slice(0, SETTINGS_PRINT);

const isPng = (bytes) => bytes[0] === 0x89;

function decoded(bytes) {
  if (isPng(bytes)) return decodePng(bytes);
  const { width, height, data } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: MOST_MB });
  return { width, height, pixels: Buffer.from(data.buffer, data.byteOffset, data.byteLength) };
}

const shapeOf = ({ tile: [wide, tall] }) => (wide / tall >= WIDE ? 1 : 0);

function filled({ width, height, pixels }) {
  const levels = [{ w: width, h: height, sums: Float32Array.from(pixels, (v, i) => ((i & 3) === 3 ? (v > CLEAR ? v / 255 : 0) : v * (pixels[i | 3] > CLEAR ? pixels[i | 3] / 255 : 0))) }];
  while (levels.at(-1).w > 1 || levels.at(-1).h > 1) {
    const { w, h, sums } = levels.at(-1), nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), next = new Float32Array(nw * nh * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const to = (Math.min(nh - 1, y >> 1) * nw + Math.min(nw - 1, x >> 1)) * 4, from = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) next[to + c] += sums[from + c];
    }
    levels.push({ w: nw, h: nh, sums: next });
  }
  const out = Buffer.from(pixels);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = (y * width + x) * 4;
    if (pixels[at + 3] > CLEAR) continue;
    for (let k = 1; k < levels.length; k++) {
      const { w, h, sums } = levels[k], from = (Math.min(h - 1, y >> k) * w + Math.min(w - 1, x >> k)) * 4;
      if (!sums[from + 3]) continue;
      for (let c = 0; c < 3; c++) out[at + c] = sums[from + c] / sums[from + 3];
      break;
    }
  }
  return { width, height, pixels: out };
}

const isFilled = ({ cut, kind }) => cut && kind === 'colour';
const nameOf = ({ stem, kind, shape, cut }) => `${stem}.${kind}${shape}${cut ? 'cut' : ''}.${MADE}`;

function sizesOf({ file, size, shape }) {
  if (!size) throw new Error(`${file}: its size is not known, textures.json does not list it`);
  const [wide, tall] = PICTURE_SHAPES[shape], most = Math.max(size[1], (size[0] * tall) / wide);
  return HEIGHTS.filter((height, k) => !k || height <= most).map((height) => [(height * wide) / tall, height]);
}

function packPicture(job) {
  let larger = decoded(readFileSync(job.file));
  return sizesOf(job).reverse().map(([width, height]) => {
    larger = fit(larger, width, height);
    return isFilled(job) ? encodePng(filled({ ...larger, width, height })) : jpeg.encode({ width, height, data: larger.pixels }, QUALITY[job.kind]).data;
  }).reverse();
}

const filesOf = (job) => sizesOf(job).map(([, height]) => join(STORE, `${nameOf(job)}.${height}.${isFilled(job) ? 'png' : 'jpg'}`));

function heldOf(job) {
  try {
    return filesOf(job).map((file) => readFileSync(checkoutFile(relative(PROJECT.root, file))));
  } catch {
    return null;
  }
}

export function tidyPictures({ images, materials }) {
  if (!existsSync(STORE)) return;
  const prints = new Set([...Object.keys(images).map((uri) => uri.split('.')[1]), ...Object.values(materials).map(({ source }) => source.print.slice(0, STEM_PRINT))]);
  for (const name of readdirSync(STORE)) {
    const [, print, , made] = name.split('.');
    if (!prints.has(print) || made !== MADE) rmSync(join(STORE, name), { force: true });
  }
}

const jobsOf = (note) => Object.entries(note?.files ?? {}).map(([kind, picture]) => {
  const job = { ...picture, kind, shape: shapeOf(note), cut: Boolean(note.cut) };
  return { ...job, key: nameOf(job) };
});

export async function keepPictures(wanted, threads) {
  const held = new Map(wanted.map((job) => [job.key, heldOf(job)])), jobs = [...new Map(wanted.map((job) => [job.key, job])).values()].filter(({ key }) => !held.get(key));
  const made = await runPool(new URL(import.meta.url), ROLE, jobs, Math.min(threads, jobs.length), packPicture);
  if (jobs.length) mkdirSync(STORE, { recursive: true });
  made.forEach((pictures, k) => {
    if (pictures.error) throw new Error(`${jobs[k].file}: ${pictures.error}`);
    held.set(jobs[k].key, pictures);
    filesOf(jobs[k]).forEach((file, size) => writeAtomic(file, pictures[size]));
  });
  return { held, made: jobs.length };
}

export const picturesOfSets = (notes) => [...notes.values()].flatMap(jobsOf);

const small = new Map();

async function smallOf(note) {
  const jobs = jobsOf(note).filter(({ kind }) => kind !== 'normal'), { held } = await keepPictures(jobs, 1);
  return { mean: note.mean, cut: Boolean(note.cut), ...Object.fromEntries(jobs.map(({ kind, key }) => [kind, decoded(held.get(key)[0])])) };
}

export async function smallPictures(listed) {
  return Object.fromEntries(await Promise.all(listed.map(async ([number, note]) => {
    const key = JSON.stringify(note);
    return [number, await (small.get(key) ?? small.set(key, smallOf(note)).get(key))];
  })));
}

export async function picturesOf(ids, notes, { root, pack, threads }) {
  const store = openStore(root, 'pictures'), waiting = new Map();
  const listed = ids.map((id) => {
    const note = notes.get(id), jobs = jobsOf(note), name = `set/${id}`;
    for (const job of jobs) if (!store.get(job.key, job.key)) waiting.set(job.key, job);
    const facts = note ? { shape: shapeOf(note), mean: note.mean, ormMean: note.ormMean, keys: jobs.map(({ kind, key }) => [kind, key]) } : store.at(name)?.facts ?? { shape: 0, mean: [1, 1, 1], ormMean: [1, 1, 1], keys: [] };
    const stamp = JSON.stringify(facts);
    if (!store.get(name, stamp)) store.put(name, stamp, [], facts);
    for (const [, key] of facts.keys) store.get(key, key);
    return { id, ...facts };
  });
  const { held, made } = await keepPictures([...waiting.values()], threads);
  for (const [key, job] of waiting) store.put(key, key, held.get(key), sizesOf(job));
  store.close();
  const mended = (values) => values.map((v) => Number(v.toFixed(4)));
  return {
    pack: store.pack, made,
    sets: listed.map(({ id, shape, mean, ormMean, keys }) => ({ id, shape, mean: { colour: mended(mean), orm: mended(ormMean) }, pictures: Object.fromEntries(keys.map(([kind, key]) => {
      const { ranges, facts } = store.at(key);
      return [kind, ranges.map((range, k) => [pack, ...range, ...facts[k]])];
    })) })),
  };
}

serveJobs(ROLE, packPicture);
