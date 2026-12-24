import { MeshoptDecoder } from 'meshoptimizer';
import { fileURLToPath } from 'node:url';
import { VERTEX, decodeMesh } from '../../engine/world/format.js';

export const WAYS_FILE = fileURLToPath(import.meta.url);
export const WAYS_CODE = 'ways 5';
export const WALLS_ERROR = 0.08;
const STEP = 1;
const FAR = 60;
const EYES = [0.7, 1.7, 3.2];
const ACROSS = 3;
const INSET = 0.35;
const RAYS = 420;
const FEWEST = 3;
const BESIDE = 0.35;
const OUT = { every: 10, share: 0.12 };
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

const WAYS = Array.from({ length: RAYS }, (_, k) => {
  const y = 1 - (2 * k + 1) / RAYS, wide = Math.sqrt(1 - y * y), turn = (k + 0.5) * GOLDEN;
  return [Math.cos(turn) * wide, y, Math.sin(turn) * wide];
});

function gridOf(meshes) {
  const total = meshes.reduce((sum, { corners }) => sum + corners.length / 9, 0), faces = new Float32Array(total * 9), owner = new Uint16Array(total), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  let at = 0;
  for (const { cell, corners } of meshes) {
    faces.set(corners, at * 9);
    owner.fill(cell, at, at + corners.length / 9);
    at += corners.length / 9;
  }
  for (let i = 0; i < faces.length; i++) {
    low[i % 3] = Math.min(low[i % 3], faces[i]);
    high[i % 3] = Math.max(high[i % 3], faces[i]);
  }
  const size = [0, 1, 2].map((a) => Math.max(1, Math.ceil((high[a] - low[a]) / STEP))), starts = new Uint32Array(size[0] * size[1] * size[2] + 1);
  const each = (use) => {
    for (let t = 0; t < total; t++) {
      const f = t * 9, from = [0, 1, 2].map((a) => Math.max(0, Math.floor((Math.min(faces[f + a], faces[f + 3 + a], faces[f + 6 + a]) - low[a]) / STEP))), to = [0, 1, 2].map((a) => Math.min(size[a] - 1, Math.floor((Math.max(faces[f + a], faces[f + 3 + a], faces[f + 6 + a]) - low[a]) / STEP)));
      for (let z = from[2]; z <= to[2]; z++) for (let y = from[1]; y <= to[1]; y++) for (let x = from[0]; x <= to[0]; x++) use(x + size[0] * (y + size[1] * z), t);
    }
  };
  each((box) => { starts[box + 1]++; });
  for (let k = 0; k + 1 < starts.length; k++) starts[k + 1] += starts[k];
  const list = new Uint32Array(starts.at(-1)), next = starts.slice();
  each((box, t) => { list[next[box]++] = t; });
  return { faces, owner, low, size, starts, list };
}

function firstHit({ faces, owner, low, size, starts, list }, o, d, isTwoSided = false) {
  const at = [0, 1, 2].map((a) => Math.floor((o[a] - low[a]) / STEP)), way = d.map(Math.sign), per = d.map((v) => Math.abs(STEP / v)), next = [0, 1, 2].map((a) => (low[a] + (at[a] + (d[a] > 0 ? 1 : 0)) * STEP - o[a]) / d[a]);
  let least = FAR, found = -1, gone = 0;
  while (gone < least) {
    if (at.every((v, a) => v >= 0 && v < size[a])) {
      const box = at[0] + size[0] * (at[1] + size[1] * at[2]);
      for (let k = starts[box]; k < starts[box + 1]; k++) {
        const f = list[k] * 9, ax = faces[f], ay = faces[f + 1], az = faces[f + 2], ux = faces[f + 3] - ax, uy = faces[f + 4] - ay, uz = faces[f + 5] - az, vx = faces[f + 6] - ax, vy = faces[f + 7] - ay, vz = faces[f + 8] - az;
        const hx = d[1] * vz - d[2] * vy, hy = d[2] * vx - d[0] * vz, hz = d[0] * vy - d[1] * vx, det = ux * hx + uy * hy + uz * hz;
        if (isTwoSided ? Math.abs(det) < 1e-12 : det < 1e-12) continue;
        const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az, p = (sx * hx + sy * hy + sz * hz) / det;
        if (p < 0 || p > 1) continue;
        const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, q = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
        if (q < 0 || p + q > 1) continue;
        const far = (vx * qx + vy * qy + vz * qz) / det;
        if (far > 1e-3 && far < least) {
          least = far;
          found = owner[list[k]];
        }
      }
    }
    const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
    gone = next[axis];
    next[axis] += per[axis];
    at[axis] += way[axis];
  }
  return { cell: found, far: least };
}

const leaves = ([x0, y0, z0, x1, y1, z1], o, d) => Math.min(...[[x0, x1], [y0, y1], [z0, z1]].map(([from, to], a) => ((d[a] > 0 ? to : from) - o[a]) / d[a]));

function passes({ quad, box }, o, d, far) {
  const held = box ?? [Math.min(quad[0], quad[2]), quad[4], Math.min(quad[1], quad[3]), Math.max(quad[0], quad[2]), quad[5], Math.max(quad[1], quad[3])];
  let from = 0, to = far;
  for (let a = 0; a < 3; a++) {
    const p = (held[a] - BESIDE - o[a]) / d[a], q = (held[a + 3] + BESIDE - o[a]) / d[a];
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  return from <= to;
}

export function waysThrough({ cells, meshes }) {
  const grid = gridOf(meshes), found = cells.map(() => new Map()), around = [];
  cells.forEach(({ kind, box, openings }, k) => {
    if (kind !== 'room') return;
    const wholes = new Set(openings.filter((way) => !way.quad && !way.box).map(({ to }) => to)), shells = new Set(), cut = openings.filter((way) => way.quad || way.box);
    for (const high of EYES) for (let i = 0; i < ACROSS * ACROSS; i++) {
      if (box[1] + high > box[4] - INSET) continue;
      const eye = [box[0] + INSET + (box[3] - box[0] - 2 * INSET) * ((i % ACROSS) / (ACROSS - 1)), box[1] + high, box[2] + INSET + (box[5] - box[2] - 2 * INSET) * (Math.floor(i / ACROSS) / (ACROSS - 1))];
      for (const way of WAYS) {
        const hit = firstHit(grid, eye, way), to = hit.cell < 0 ? -1 : hit.cell;
        if (to >= 0 && cells[to].kind === 'shell' && !cut.some((one) => one.to < 0 && passes(one, eye, way, hit.far))) shells.add(to);
        if (to === k || shells.has(to) || wholes.has(to) || cut.some((one) => passes(one, eye, way, hit.far))) continue;
        const out = leaves(box, eye, way), at = eye.map((v, a) => v + way[a] * Math.min(out, hit.far)), one = found[k].get(to) ?? found[k].set(to, { rays: 0, box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] }).get(to);
        one.rays++;
        at.forEach((v, a) => {
          one.box[a] = Math.min(one.box[a], v - BESIDE);
          one.box[a + 3] = Math.max(one.box[a + 3], v + BESIDE);
        });
      }
    }
    around[k] = shells;
  });
  return found.map((list, k) => [...[...around[k] ?? []].map((to) => ({ to, quad: null })), ...[...list].filter(([to, { rays }]) => rays >= FEWEST && !around[k].has(to)).map(([to, { box }]) => ({ to, quad: null, box: box.map((v) => Number(v.toFixed(2))) }))]);
}

// which pieces stand in the open: of the rays from one of their points more than a few meet neither wall nor pane
export function inTheOpen({ asked, meshes }) {
  const grid = gridOf(meshes), rays = WAYS.filter((_, k) => k % OUT.every === 0);
  return asked.map((points) => points.some((point) => rays.reduce((free, way) => free + (firstHit(grid, point, way, true).cell < 0 ? 1 : 0), 0) / rays.length > OUT.share));
}

export function wallsOf(bytes, programs = ['surface']) {
  const { vertices, indices, draws, from, step } = decodeMesh(bytes, MeshoptDecoder), view = new DataView(vertices.buffer, vertices.byteOffset), shown = draws.filter(({ program }) => programs.includes(program)), corners = new Float32Array(shown.reduce((sum, { count }) => sum + count, 0) * 3);
  let at = 0;
  for (const { first, count } of shown) for (let i = 0; i < count; i++) for (let a = 0; a < 3; a++) corners[at++] = from[a] + view.getUint16(indices[first + i] * VERTEX.stride + a * 2, true) * step[a];
  return corners;
}
