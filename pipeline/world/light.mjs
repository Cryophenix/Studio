import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { encodeLight } from '../../engine/world/format.js';
import { threadPool } from '../../tools/threads.mjs';

const HERE = fileURLToPath(import.meta.url);
const STEP = { room: 0.25, shell: 0.5, ground: 1 };
const MOST_POINTS = { room: 16384, shell: 65536, ground: 16384 };
const FINEST = 4;
const BRICK = 8;
const LEAST = 4;
const JOBS_A_THREAD = 4;
const LUMA = [0.2126, 0.7152, 0.0722];

const code = createHash('sha1').update(readFileSync(HERE)).digest('hex');

// `into` holds the light a surface gets, averaged over all the ways it can face (r, g, b), then the average of its brightness times the way it faces
export function addSides(into, six) {
  for (let axis = 0; axis < 3; axis++) {
    const one = six[axis * 2], other = six[axis * 2 + 1];
    for (let a = 0; a < 3; a++) {
      into[a] += (one[a] + other[a]) / 6;
      into[3 + axis] += (LUMA[a] * (one[a] - other[a])) / 6;
    }
  }
}

// a lamp lights by the cosine: its average over the sphere is a quarter, its first moment a sixth
export function addLamp(into, colour, light, toward) {
  const bright = ((colour[0] * LUMA[0] + colour[1] * LUMA[1] + colour[2] * LUMA[2]) * light) / 6;
  for (let a = 0; a < 3; a++) {
    into[a] += (colour[a] * light) / 4;
    into[3 + a] += bright * toward[a];
  }
}

// RGB9E5: three mantissas of nine bits and one exponent of five, bias 15
function shared(r, g, b) {
  const most = Math.min(65408, Math.max(r, g, b, 0));
  if (most < 2 ** -24) return 0;
  let exponent = Math.max(-16, Math.floor(Math.log2(most))) + 16;
  if (Math.round(most / 2 ** (exponent - 24)) > 511) exponent++;
  const [x, y, z] = [r, g, b].map((v) => Math.min(511, Math.max(0, Math.round(v / 2 ** (exponent - 24) / FINEST) * FINEST)));
  return (x | (y << 9) | (z << 18) | (exponent << 27)) >>> 0;
}

export function gridOf(kind, box) {
  const extents = [0, 1, 2].map((a) => Math.max(0.5, box[a + 3] - box[a])), sizeAt = (step) => extents.map((extent) => {
    const points = Math.ceil(extent / step);
    return points <= LEAST ? LEAST : Math.ceil(points / BRICK) * BRICK;
  });
  let step = STEP[kind], size = sizeAt(step);
  while (size[0] * size[1] * size[2] > MOST_POINTS[kind]) size = sizeAt(step *= 1.05);
  return size;
}

export async function volumes({ module, cells }) {
  const { lightIn } = await import(pathToFileURL(module).href);
  await MeshoptEncoder.ready;
  return cells.map(({ path, kind, box, size }) => {
    const [across, high, deep] = size, lit = lightIn({ path, kind, box, size }), count = across * high * deep, colour = new Uint32Array(count), way = new Int8Array(count * 4), into = new Float64Array(6), step = [across, high, deep].map((n, a) => (box[a + 3] - box[a]) / n);
    for (let k = 0; k < deep; k++) for (let i = 0; i < across; i++) for (let j = 0; j < high; j++) {
      into.fill(0);
      lit(box[0] + (i + 0.5) * step[0], box[1] + (j + 0.5) * step[1], box[2] + (k + 0.5) * step[2], into);
      const at = i + across * (j + high * k), long = Math.hypot(into[3], into[4], into[5]), mean = into[0] * LUMA[0] + into[1] * LUMA[1] + into[2] * LUMA[2];
      colour[at] = shared(into[0], into[1], into[2]);
      if (long > 0) for (let a = 0; a < 3; a++) way[at * 4 + a] = Math.round(((into[3 + a] / long) * 127) / FINEST) * FINEST;
      // light from one side alone has a first moment of two thirds of its mean
      way[at * 4 + 3] = Math.floor((Math.min(1, mean > 0 ? (long * 1.5) / mean : 0) * 255) / FINEST) * FINEST;
    }
    return encodeLight({ colour, way }, MeshoptEncoder);
  });
}

export async function packLight(cells, { module, store, threads }) {
  if (!module) return 0;
  const { lightPrint } = await import(pathToFileURL(module).href), prints = new Map(), waiting = [];
  for (const { path, kind, box } of cells) {
    const place = path.split('/').slice(0, 3).join('/');
    if (!prints.has(place)) prints.set(place, lightPrint(path));
    if (!prints.get(place)) continue;
    const size = gridOf(kind, box), stamp = createHash('sha1').update([code, prints.get(place), box, size].join('|')).digest('hex');
    if (!store.get(`light/${path}`, stamp)) waiting.push({ path, kind, box, size, stamp });
  }
  if (!waiting.length) return 0;
  const pool = threadPool(Math.min(threads, waiting.length)), shares = Math.min(waiting.length, pool.size * JOBS_A_THREAD);
  try {
    await Promise.all(Array.from({ length: shares }, async (_, share) => {
      const mine = waiting.filter((_one, k) => k % shares === share);
      (await pool.run(HERE, 'volumes', { module, cells: mine })).forEach((bytes, k) => store.put(`light/${mine[k].path}`, mine[k].stamp, [bytes], { box: mine[k].box, size: mine[k].size }));
    }));
  } finally {
    await pool.close();
  }
  return waiting.length;
}
