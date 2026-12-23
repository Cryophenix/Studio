import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import jpeg from 'jpeg-js';
import { PICTURE_SHAPES } from '../../engine/world/format.js';
import { decodePng, encodePng, fit } from '../../tools/png.mjs';
import { runPool, serveJobs } from '../bake/pool.mjs';
import { openStore } from './store.mjs';

const ROLE = 'world-picture';
const HEIGHTS = [128, 512, 1024];
const QUALITY = { colour: 86, normal: 88, orm: 82 };
const WIDE = Math.SQRT2;
const MOST_MB = 1024;
const SETTINGS = JSON.stringify([HEIGHTS, QUALITY]);
const CUT_SETTINGS = 'filled';
const CLEAR = 8;

const isPng = (bytes) => bytes[0] === 0x89;

function decoded(bytes) {
  if (isPng(bytes)) return decodePng(bytes);
  const { width, height, data } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: MOST_MB });
  return { width, height, pixels: Buffer.from(data.buffer, data.byteOffset, data.byteLength) };
}

const shapeOf = ({ tile: [wide, tall] }) => (wide / tall >= WIDE ? 1 : 0);

// the see-through part takes the colours around it, so that a small copy of the picture does not darken (push and pull, Gortler et al. 1996)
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

function packPicture({ file, kind, shape, cut }) {
  const image = decoded(readFileSync(file)), [wide, tall] = PICTURE_SHAPES[shape], most = Math.max(image.height, (image.width * tall) / wide);
  return HEIGHTS.filter((height, k) => !k || height <= most).map((height) => {
    const width = (height * wide) / tall, sized = fit(image, width, height);
    return { width, height, bytes: cut && kind === 'colour' ? encodePng(filled({ ...sized, width, height })) : jpeg.encode({ width, height, data: sized.pixels }, QUALITY[kind]).data };
  });
}

export async function picturesOf(ids, notes, { root, pack, threads }) {
  const store = openStore(root, 'pictures'), waiting = [];
  const listed = ids.map((id) => {
    const note = notes.get(id), shape = note ? shapeOf(note) : 0;
    const keys = Object.entries(note?.files ?? {}).map(([kind, { file, print }]) => {
      const key = `${basename(print)}/${shape}`, stamp = `${print}|${SETTINGS}${note.cut ? CUT_SETTINGS : ''}`;
      if (!store.get(key, stamp)) waiting.push({ key, stamp, file, kind, shape, cut: Boolean(note.cut) });
      return [kind, key];
    });
    return { id, shape, mean: note?.mean ?? [1, 1, 1], ormMean: note?.ormMean ?? [1, 1, 1], keys };
  });
  const jobs = [...new Map(waiting.map((job) => [job.key, job])).values()], made = await runPool(new URL(import.meta.url), ROLE, jobs, Math.min(threads, jobs.length), packPicture);
  made.forEach((sizes, k) => {
    if (sizes.error) throw new Error(`${jobs[k].file}: ${sizes.error}`);
    store.put(jobs[k].key, jobs[k].stamp, sizes.map(({ bytes }) => bytes), sizes.map(({ width, height }) => [width, height]));
  });
  store.close();
  const mended = (values) => values.map((v) => Number(v.toFixed(4)));
  return {
    pack: store.pack, made: jobs.length,
    sets: listed.map(({ id, shape, mean, ormMean, keys }) => ({ id, shape, mean: { colour: mended(mean), orm: mended(ormMean) }, pictures: Object.fromEntries(keys.map(([kind, key]) => {
      const { ranges, facts } = store.at(key);
      return [kind, ranges.map((range, k) => [pack, ...range, ...facts[k]])];
    })) })),
  };
}

serveJobs(ROLE, packPicture);
