import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { encodeLight } from '../../engine/world/format.js';
import { TURN, farShare, lampFall } from '../../engine/world/light.js';

const HERE = fileURLToPath(import.meta.url);
const STEP = { room: 0.25, shell: 0.5, ground: 1 };
const MOST_POINTS = { room: 16384, shell: 65536, ground: 16384 };
const FINEST = 4;
const BRICK = 8;
const LEAST = 4;
const CELLS_A_JOB = 8;

const code = [HERE, fileURLToPath(new URL('../../engine/world/light.js', import.meta.url))].reduce((hash, file) => hash.update(readFileSync(file)), createHash('sha1')).digest('hex');

// `into` holds the light of the lamps a surface gets, averaged over all the ways it can face, the share of the sky seen from there, nothing, the average of the lamps' light times the way it faces, and the number of the strongest lamp of the room itself, from 1
export function addSky(into, seen) {
  into[1] += seen;
}

// a lamp lights by the cosine: its average over the sphere is a quarter, its first moment a sixth
function addLamp(into, light, [x, y, z]) {
  into[0] += light / 4;
  into[3] += (light / 6) * x;
  into[4] += (light / 6) * y;
  into[5] += (light / 6) * z;
}

// `lamps` are those that can light the point: { at: [x, height, y], scale, number, open }, `open` the share of one that comes through a doorway, left out for a lamp of the room itself. The strongest of the room lights what is near it a pixel at a time, so only its far share is laid down here
export function addLamps(into, lamps, [x, y, z], reach) {
  let strongest = null, most = 0;
  const lit = [];
  for (const { at, scale, number, open } of lamps) {
    const away = [at[0] - x, at[1] - y, at[2] - z], d = Math.hypot(...away), light = lampFall(d, scale, reach) * (open ? open([x, y, z]) : 1);
    if (light <= 0 || d === 0) continue;
    const one = { light, d, toward: away.map((v) => v / d), number };
    lit.push(one);
    if (!open && light > most) [strongest, most] = [one, light];
  }
  for (const one of lit) addLamp(into, one === strongest ? one.light * farShare(one.d) : one.light, one.toward);
  into[6] = strongest?.number ?? 0;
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
    const [across, high, deep] = size, lit = lightIn({ path, kind, box, size }), count = across * high * deep, colour = new Uint32Array(count), way = new Int8Array(count * 4), nearest = new Uint16Array(count), into = new Float64Array(7), step = [across, high, deep].map((n, a) => (box[a + 3] - box[a]) / n);
    for (let k = 0; k < deep; k++) for (let i = 0; i < across; i++) for (let j = 0; j < high; j++) {
      into.fill(0);
      lit(box[0] + (i + 0.5) * step[0], box[1] + (j + 0.5) * step[1], box[2] + (k + 0.5) * step[2], into);
      const at = i + across * (j + high * k), long = Math.hypot(into[3], into[4], into[5]), mean = into[0];
      colour[at] = shared(into[0], into[1], 0);
      nearest[at] = into[6];
      if (long > 0) for (let a = 0; a < 3; a++) way[at * 4 + a] = Math.round(((into[3 + a] / long) * TURN) / FINEST) * FINEST;
      // a lamp alone has a first moment of two thirds of its mean
      way[at * 4 + 3] = Math.floor((Math.min(1, mean > 0 ? (long * 1.5) / mean : 0) * 255) / FINEST) * FINEST;
    }
    return encodeLight({ colour, way, nearest }, MeshoptEncoder);
  });
}

export async function packLight(cells, { module, store, pool }) {
  if (!module) return 0;
  const { lightPrint } = await import(pathToFileURL(module).href), waiting = [];
  for (const { path, kind, box } of cells) {
    const size = gridOf(kind, box), print = lightPrint({ path, kind, box, size });
    if (!print) continue;
    const stamp = createHash('sha1').update([code, print, box, size].join('|')).digest('hex');
    if (!store.get(`light/${path}`, stamp)) waiting.push({ path, kind, box, size, stamp });
  }
  if (!waiting.length) return 0;
  const shares = Math.ceil(waiting.length / CELLS_A_JOB);
  await Promise.all(Array.from({ length: shares }, async (_, share) => {
    const mine = waiting.filter((_one, k) => k % shares === share);
    (await pool.run(HERE, 'volumes', { module, cells: mine })).forEach((bytes, k) => store.put(`light/${mine[k].path}`, mine[k].stamp, [bytes], { box: mine[k].box, size: mine[k].size }));
  }));
  return waiting.length;
}
