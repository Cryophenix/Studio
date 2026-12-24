import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { fileURLToPath } from 'node:url';
import { VERTEX, decodeMesh, encodeMesh, normalOf } from '../../engine/world/format.js';
import { boxOf, compacted, gathered, simplified } from './shapes.mjs';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

export const FAR = fileURLToPath(import.meta.url);
const FAR_ERRORS = [0.2, 0.5, 1.2];
const SOURCE_ERROR = 0.1;
const PIECE_ERROR = 0.15;
const LEAVES_THINNER = 3;
const LEAST = { outdoors: 1.8, green: 3, rooms: 3 };
const PART = 120;
const KEPT_OF = 0.8;
const TEXEL = 0.3;
const BEHIND = 0.45;
const AROUND = 12;
const RISES = [3, 28];
const EDGE = 1e-6;
const DEG = Math.PI / 180;

const levelFor = (errors, most) => Math.max(0, errors.findLastIndex((error) => error <= most));
const leavesOf = (errors, scale = 1) => FAR_ERRORS.map((error) => levelFor(errors, (error * LEAVES_THINNER) / scale));

// the levels a far block is made of: every block of every cell, and what stands in them and is large enough to be missed
export function farSources(cells, models) {
  const out = [];
  for (const { cell, facts } of cells) {
    let at = facts.errors.length;
    const take = (first, errors) => out.push({ store: 'cells', key: `shape/${cell.path}`, level: first + levelFor(errors, SOURCE_ERROR), leaves: leavesOf(errors).map((level) => first + level) });
    if (at) take(0, facts.errors);
    for (const { errors, parts } of facts.blocks) {
      if (!parts && errors.length) take(at, errors);
      at += errors.length;
    }
    const least = cell.kind === 'room' ? LEAST.rooms : LEAST.outdoors;
    for (const { asset, at: stood, turn, scale, tint } of cell.pieces) {
      const { box, errors } = models.at(`model/${asset}`).facts, most = Math.max(...scale), long = Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) * most;
      if (errors.length && long >= least) out.push({ long, store: 'models', key: `model/${asset}`, level: levelFor(errors, PIECE_ERROR / most), leaves: leavesOf(errors, most), place: { at: stood, turn, scale, tint } });
    }
  }
  return out;
}

function partsOf(bytes, place) {
  const { count, vertices, indices, draws, from, step, uvFrom, uvStep } = decodeMesh(bytes, MeshoptDecoder), view = new DataView(vertices.buffer, vertices.byteOffset);
  const mesh = { positions: new Float32Array(count * 3), normals: new Float32Array(count * 3), uvs: new Float32Array(count * 2), colours: new Uint8Array(count * 4), occlusion: new Uint8Array(count), row: new Uint16Array(count) };
  const { at, turn, scale, tint = null } = place ?? { at: [0, 0, 0], turn: 0, scale: [1, 1, 1] }, angle = -turn * DEG, cos = Math.cos(angle), sin = Math.sin(angle);
  for (let v = 0; v < count; v++) {
    const o = v * VERTEX.stride, [x, y, z] = [0, 1, 2].map((a) => (from[a] + view.getUint16(o + a * 2, true) * step[a]) * scale[a]), n = normalOf(view.getInt8(o + VERTEX.normal.at), view.getInt8(o + VERTEX.normal.at + 1)).map((part, a) => part / scale[a]), long = Math.hypot(...n) || 1;
    mesh.positions.set([at[0] + x * cos + z * sin, at[1] + y, at[2] - x * sin + z * cos], v * 3);
    mesh.normals.set([(n[0] * cos + n[2] * sin) / long, n[1] / long, (n[2] * cos - n[0] * sin) / long], v * 3);
    for (const a of [0, 1]) mesh.uvs[v * 2 + a] = uvFrom[a] + view.getUint16(o + VERTEX.uv.at + a * 2, true) * uvStep[a];
    for (const a of [0, 1, 2, 3]) mesh.colours[v * 4 + a] = vertices[o + VERTEX.colour.at + a] * (tint && a < 3 ? tint[a] : 1);
    mesh.occlusion[v] = vertices[o + VERTEX.occlusion.at];
    mesh.row[v] = view.getUint16(o + VERTEX.material.at, true);
  }
  return draws.map(({ program, first, count: corners }) => ({ ...mesh, program: program === 'leaves' ? 'leaves' : 'surface', indices: indices.subarray(first, first + corners) }));
}

const waysAround = () => RISES.flatMap((rise) => Array.from({ length: AROUND }, (_, k) => {
  const turn = (k + (rise === RISES[0] ? 0 : 0.5)) * 2 * Math.PI / AROUND, flat = Math.cos(rise * DEG);
  return [Math.sin(turn) * flat, Math.sin(rise * DEG), Math.cos(turn) * flat];
}));

// a triangle is kept when its middle or one of its corners is in sight of an eye that stands far outside on any side
function seenFromOutside({ positions: P, triangles: { surface } }) {
  const count = P.length / 3, kept = new Uint8Array(surface.length / 3), p = new Float32Array(count), q = new Float32Array(count), depth = new Float32Array(count);
  for (const way of waysAround()) {
    const flat = Math.hypot(way[0], way[2]), u = [way[2] / flat, 0, -way[0] / flat], v = [way[1] * u[2], way[2] * u[0] - way[0] * u[2], -way[1] * u[0]];
    let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity;
    for (let k = 0; k < count; k++) {
      const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
      p[k] = (x * u[0] + z * u[2]) / TEXEL;
      q[k] = (x * v[0] + y * v[1] + z * v[2]) / TEXEL;
      depth[k] = x * way[0] + y * way[1] + z * way[2];
      left = Math.min(left, p[k]);
      right = Math.max(right, p[k]);
      low = Math.min(low, q[k]);
      high = Math.max(high, q[k]);
    }
    const x0 = Math.floor(left) - 1, y0 = Math.floor(low) - 1, wide = Math.ceil(right) - x0 + 2, tall = Math.ceil(high) - y0 + 2, map = new Float32Array(wide * tall).fill(-Infinity);
    for (let t = 0; t < surface.length; t += 3) {
      const a = surface[t], b = surface[t + 1], c = surface[t + 2], area = (p[b] - p[a]) * (q[c] - q[a]) - (p[c] - p[a]) * (q[b] - q[a]);
      if (Math.abs(area) < EDGE) continue;
      const fromX = Math.ceil(Math.min(p[a], p[b], p[c]) - 0.5), toX = Math.floor(Math.max(p[a], p[b], p[c]) - 0.5), fromY = Math.ceil(Math.min(q[a], q[b], q[c]) - 0.5), toY = Math.floor(Math.max(q[a], q[b], q[c]) - 0.5);
      for (let y = fromY; y <= toY; y++) for (let x = fromX; x <= toX; x++) {
        const sx = x + 0.5, sy = y + 0.5, wa = ((p[b] - sx) * (q[c] - sy) - (p[c] - sx) * (q[b] - sy)) / area, wb = ((p[c] - sx) * (q[a] - sy) - (p[a] - sx) * (q[c] - sy)) / area, wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        const at = (y - y0) * wide + x - x0, d = wa * depth[a] + wb * depth[b] + wc * depth[c];
        if (d > map[at]) map[at] = d;
      }
    }
    const shows = (x, y, d) => d + BEHIND >= map[(Math.floor(y) - y0) * wide + Math.floor(x) - x0];
    for (let t = 0; t < kept.length; t++) {
      if (kept[t]) continue;
      const a = surface[t * 3], b = surface[t * 3 + 1], c = surface[t * 3 + 2], facing = (p[b] - p[a]) * (q[c] - q[a]) - (p[c] - p[a]) * (q[b] - q[a]);
      if (facing <= 0) continue;
      const mx = (p[a] + p[b] + p[c]) / 3, my = (q[a] + q[b] + q[c]) / 3, md = (depth[a] + depth[b] + depth[c]) / 3;
      kept[t] = Number(shows(mx, my, md) || [a, b, c].some((k) => shows(p[k] * 0.9 + mx * 0.1, q[k] * 0.9 + my * 0.1, depth[k] * 0.9 + md * 0.1)));
    }
  }
  return { surface: surface.filter((_, i) => kept[Math.floor(i / 3)]) };
}

// what has leaves keeps the levels it was thinned to, its stems with them; the rest is one surface, simplified together
export function packFar({ sources }) {
  const read = sources.map((source) => ({ ...source, parts: partsOf(source.bytes, source.place) })), isLeafy = ({ parts }) => parts.some(({ program }) => program === 'leaves');
  const whole = gathered(read.filter((source) => !isLeafy(source)).flatMap(({ parts }) => parts)), leafy = read.filter((source) => isLeafy(source) && !(source.long < LEAST.green));
  if (!whole.positions.length) return { parts: [], from: 0 };
  let surface = compacted({ ...whole, triangles: seenFromOutside(whole) });
  const box = boxOf(surface), [across, deep] = [0, 2].map((a) => Math.max(1, Math.round((box[a + 3] - box[a]) / PART))), parts = Array.from({ length: across * deep }, () => []);
  const partOf = ({ positions }, list, t) => [0, 2].reduce((at, a) => {
    const n = a ? deep : across, middle = (positions[list[t] * 3 + a] + positions[list[t + 1] * 3 + a] + positions[list[t + 2] * 3 + a]) / 3;
    return at * n + Math.min(n - 1, Math.max(0, Math.floor((middle - box[a]) / (box[a + 3] - box[a] || 1) * n)));
  }, 0);
  FAR_ERRORS.forEach((error, level) => {
    surface = compacted(simplified(surface, error));
    const lists = parts.map(() => []), green = gathered(leafy.flatMap(({ leaves, place }) => partsOf(leaves[level], place)));
    for (const [program, mesh] of [['surface', surface], ['surface', green], ['leaves', green]]) {
      const own = parts.map(() => []), all = mesh.triangles[program];
      for (let t = 0; t < all.length; t += 3) own[partOf(mesh, all, t)].push(all[t], all[t + 1], all[t + 2]);
      own.forEach((list, k) => {
        if (!list.length) return;
        const one = compacted({ ...mesh, triangles: { [program]: Uint32Array.from(list) } });
        lists[k].push({ ...one, row: one.materials, program, indices: one.triangles[program] });
      });
    }
    lists.forEach((list, k) => {
      const triangles = list.reduce((sum, { indices }) => sum + indices.length / 3, 0), before = parts[k].at(-1);
      if (!triangles || (before && triangles > before.triangles * KEPT_OF)) return;
      const own = gathered(list);
      parts[k].push({ bytes: encodeMesh(own, MeshoptEncoder), error, triangles, box: boxOf(own), rows: [...new Set(own.materials)] });
    });
  });
  return { parts: parts.filter((levels) => levels.length), from: sources.length };
}