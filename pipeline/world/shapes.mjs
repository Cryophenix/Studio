import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { fileURLToPath } from 'node:url';
import { PROGRAMS, encodeMesh, encodeSolid } from '../../engine/world/format.js';
import { cross } from '../../engine/world/maths.js';
import { grownCrystal } from '../../made/crystals/grown.mjs';
import { openGlb, partsOf } from './glb.mjs';
import { trueErrors } from './outline.mjs';
import { thinnedLevels } from './thinning.mjs';

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
MeshoptSimplifier.useExperimentalFeatures = true;

export const SHAPES = fileURLToPath(import.meta.url);
const UP = new Vector3(0, 1, 0);
const KEPT_OF = 0.8;
const KEEPS_SEAMS = 0.01;
const LOOSE = 0.1;
const PROTECTED = 2;
const FARTHER = [0.005, 0.012, 0.03, 0.07, 0.15];
const LEAFY = 0.3;
const FEWEST = 24;
const BLOCK = { metres: [28, Infinity, 28], triangles: 6000 };
const PART = { metres: [12, Infinity, 12], triangles: 1500 };
const PART_ERROR = 0.08;
const FAR = 0.15;
const FAR_SHARE = 0.05;
const LOCKED = 1;
const FACING = 0.7;
const STACKED = 4;
const SAMPLES = 24;
const TOUCHING = 0.001;
const TILES = 64;
const CALM = 0.01;
const WEB = 1.25;
const HAIR = 0.5;
const DOTS = 4;
const SHRUNK = 0.2;
const WHOLE_SHARE = 0.02;
const SOURCE_ERROR = 0.02;
const SOLID_ERROR = 0.03;
const STILL = 255;
const NORMAL_WEIGHT = 0.03;
const UV_WEIGHT = 0.5;
const COLOUR_WEIGHT = 0.05;
const ATTRIBUTES = 8;
const WEIGHTS = [NORMAL_WEIGHT, NORMAL_WEIGHT, NORMAL_WEIGHT, UV_WEIGHT, UV_WEIGHT, COLOUR_WEIGHT, COLOUR_WEIGHT, COLOUR_WEIGHT];
const LOOSE_WEIGHTS = [0.01, 0.01, 0.01, UV_WEIGHT, UV_WEIGHT, 0.02, 0.02, 0.02];

const curved = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055);
const byteOf = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

export function inBytes(values, width) {
  const count = values.length / width, bytes = new Uint8Array(count * 4).fill(255);
  for (let v = 0; v < count; v++) for (let c = 0; c < 3; c++) bytes[v * 4 + c] = byteOf(curved(values[v * width + c]));
  return bytes;
}

const widest = (x, y, z) => (Math.abs(x) >= Math.max(Math.abs(y), Math.abs(z)) ? 0 : Math.abs(y) >= Math.abs(z) ? 1 : 2);

export function laidByWidest({ positions, normals, colours = null, occlusion = null, indices }) {
  const count = positions.length / 3, copies = new Int32Array(count * 3).fill(-1), source = [], sides = [], into = new Uint32Array(indices.length);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3], P = positions;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], side = widest(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    for (let k = 0; k < 3; k++) {
      const v = indices[t + k], key = v * 3 + side;
      if (copies[key] < 0) {
        copies[key] = source.length;
        source.push(v);
        sides.push(side);
      }
      into[t + k] = copies[key];
    }
  }
  const taken = (values, width) => {
    const out = new values.constructor(source.length * width);
    source.forEach((v, k) => { for (let a = 0; a < width; a++) out[k * width + a] = values[v * width + a]; });
    return out;
  };
  const uvs = new Float32Array(source.length * 2);
  source.forEach((v, k) => {
    const [x, y, z] = [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
    uvs.set(sides[k] === 0 ? [z, -y] : sides[k] === 1 ? [x, z] : [x, -y], k * 2);
  });
  return { positions: taken(positions, 3), normals: taken(normals, 3), uvs, colours: colours && taken(colours, 4), occlusion: occlusion && taken(occlusion, 1), indices: into, source };
}

function smoothNormals(positions, indices) {
  const normals = new Float32Array(positions.length), P = positions;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    for (const at of [a, b, c]) {
      normals[at] += uy * vz - uz * vy;
      normals[at + 1] += uz * vx - ux * vz;
      normals[at + 2] += ux * vy - uy * vx;
    }
  }
  return normals;
}

export function gathered(parts) {
  const count = parts.reduce((sum, { positions }) => sum + positions.length / 3, 0);
  const all = { positions: new Float32Array(count * 3), normals: new Float32Array(count * 3), uvs: new Float32Array(count * 2), colours: new Uint8Array(count * 4).fill(255), occlusion: new Uint8Array(count).fill(STILL), materials: new Uint16Array(count) };
  const corners = Object.fromEntries(PROGRAMS.map((program) => [program, 0]));
  for (const { program, indices } of parts) corners[program] += indices.length;
  all.triangles = Object.fromEntries(PROGRAMS.map((program) => [program, new Uint32Array(corners[program])]));
  const next = Object.fromEntries(PROGRAMS.map((program) => [program, 0]));
  let base = 0;
  for (const { program, row, positions, normals, uvs, colours, occlusion, indices } of parts) {
    const points = positions.length / 3;
    all.positions.set(positions, base * 3);
    all.normals.set(normals, base * 3);
    all.uvs.set(uvs, base * 2);
    if (colours) all.colours.set(colours, base * 4);
    if (occlusion) all.occlusion.set(occlusion, base);
    if (typeof row === 'number') all.materials.fill(row, base, base + points);
    else all.materials.set(row, base);
    const into = all.triangles[program];
    for (let i = 0; i < indices.length; i++) into[next[program] + i] = indices[i] + base;
    next[program] += indices.length;
    base += points;
  }
  return all;
}

const FIELDS = { positions: 3, normals: 3, uvs: 2, colours: 4, occlusion: 1, materials: 1, locks: 1, origin: 1 };

const takenAt = (mesh, from) => Object.fromEntries(Object.entries(FIELDS).filter(([name]) => mesh[name]).map(([name, width]) => {
  const values = mesh[name], out = new values.constructor(from.length * width);
  for (let k = 0; k < from.length; k++) for (let a = 0; a < width; a++) out[k * width + a] = values[from[k] * width + a];
  return [name, out];
}));

let at = new Int32Array(0), from = new Uint32Array(0);

export function compacted(mesh) {
  const count = mesh.positions.length / 3, triangles = {};
  if (at.length < count) [at, from] = [new Int32Array(count).fill(-1), new Uint32Array(count)];
  let used = 0;
  for (const [program, list] of Object.entries(mesh.triangles)) {
    const into = new Uint32Array(list?.length ?? 0);
    for (let k = 0; k < into.length; k++) {
      const v = list[k];
      if (at[v] < 0) {
        at[v] = used;
        from[used++] = v;
      }
      into[k] = at[v];
    }
    triangles[program] = into;
  }
  for (let k = 0; k < used; k++) at[from[k]] = -1;
  return used === count ? mesh : { ...mesh, ...takenAt(mesh, from.subarray(0, used)), triangles };
}

function putBack(whole, parts) {
  return compacted({ ...whole, triangles: Object.fromEntries(PROGRAMS.map((program) => {
    const lists = parts.map(({ triangles, origin }) => [triangles[program] ?? [], origin]), all = new Uint32Array(lists.reduce((sum, [list]) => sum + list.length, 0));
    let next = 0;
    for (const [list, origin] of lists) for (let k = 0; k < list.length; k++) all[next++] = origin[list[k]];
    return [program, all];
  })) });
}

export function boxOf({ positions }) {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    if (positions[i] < box[axis]) box[axis] = positions[i];
    if (positions[i] > box[axis + 3]) box[axis + 3] = positions[i];
  }
  return box.map((v) => Number(v.toFixed(3)));
}

function edgesOfMaterials({ positions, materials }) {
  const same = MeshoptSimplifier.generatePositionRemap(positions, 3), shared = new Uint8Array(materials.length), edges = new Uint8Array(materials.length);
  for (let v = 0; v < materials.length; v++) if (materials[v] !== materials[same[v]]) shared[same[v]] = 1;
  for (let v = 0; v < materials.length; v++) if (shared[same[v]]) edges[v] = PROTECTED;
  return edges;
}

function metresPerLay({ positions, uvs, materials, triangles: { surface }, figured }) {
  const long = new Map();
  if (figured) for (let i = 0; i < surface.length; i += 3) {
    const [a, b, c] = surface.subarray(i, i + 3), row = materials[a];
    if (!figured.has(row)) continue;
    const side = (list, n, v) => Array.from({ length: n }, (_, k) => list[v * n + k] - list[a * n + k]);
    const [bu, bv] = side(uvs, 2, b), [cu, cv] = side(uvs, 2, c), laid = Math.abs(bu * cv - bv * cu), area = Math.hypot(...cross(side(positions, 3, b), side(positions, 3, c)));
    const held = long.get(row) ?? long.set(row, [0, 0]).get(row);
    held[0] += Math.sqrt(area * laid);
    held[1] += laid;
  }
  return new Map([...long].map(([row, [metres, laid]]) => [row, laid ? metres / laid / UV_WEIGHT : 1]));
}

export function simplified(mesh, error, { loose = LOOSE } = {}) {
  const indices = mesh.triangles.surface, count = mesh.positions.length / 3;
  const glass = mesh.triangles.glass?.length ? MeshoptSimplifier.simplify(mesh.triangles.glass, mesh.positions, 3, 0, error, ['ErrorAbsolute', 'Prune', ...(error > loose ? ['Permissive'] : [])])[0] : mesh.triangles.glass;
  if (!indices.length) return { ...mesh, triangles: { ...mesh.triangles, ...(glass && { glass }) } };
  const attributes = new Float32Array(count * ATTRIBUTES), metres = metresPerLay(mesh);
  for (let v = 0; v < count; v++) {
    for (let k = 0; k < 3; k++) attributes[v * ATTRIBUTES + k] = mesh.normals[v * 3 + k];
    const wide = metres.get(mesh.materials[v]) ?? (error <= loose ? 1 : 0);
    for (let k = 0; k < 2; k++) attributes[v * ATTRIBUTES + 3 + k] = mesh.uvs[v * 2 + k] * wide;
    for (let k = 0; k < 3; k++) attributes[v * ATTRIBUTES + 5 + k] = mesh.colours[v * 4 + k] / 255;
  }
  const scale = MeshoptSimplifier.getScale(mesh.positions, 3), weights = (error > loose ? LOOSE_WEIGHTS : WEIGHTS).map((weight) => weight / scale);
  const edges = error > KEEPS_SEAMS ? edgesOfMaterials(mesh) : mesh.locks ? new Uint8Array(count) : null;
  if (mesh.locks && edges) for (let v = 0; v < count; v++) edges[v] |= mesh.locks[v];
  const [surface] = MeshoptSimplifier.simplifyWithAttributes(indices, mesh.positions, 3, attributes, ATTRIBUTES, weights, edges, 0, error, ['ErrorAbsolute', 'Prune', ...(error > KEEPS_SEAMS ? ['Permissive'] : [])]);
  return { ...mesh, triangles: { ...mesh.triangles, surface, ...(glass && { glass }) } };
}

function partsWithin({ positions, materials }, list) {
  const count = positions.length / 3, same = MeshoptSimplifier.generatePositionRemap(positions, 3), first = new Int32Array(count).fill(-1), next = new Int32Array(count).fill(-1), up = new Int32Array(count).fill(-1);
  const topOf = (v) => {
    let own = up[v];
    if (own < 0) {
      own = first[same[v]];
      while (own >= 0 && materials[own] !== materials[v]) own = next[own];
      if (own < 0) {
        own = v;
        next[v] = first[same[v]];
        first[same[v]] = v;
      }
      up[v] = own;
    }
    while (up[own] !== own) own = up[own] = up[up[own]];
    up[v] = own;
    return own;
  };
  for (let t = 0; t < list.length; t += 3) {
    const a = topOf(list[t]), b = topOf(list[t + 1]);
    if (a !== b) up[b] = a;
    const c = topOf(list[t + 2]);
    if (a !== c) up[c] = a;
  }
  return topOf;
}

function facesByPart(surface, partOf) {
  const count = surface.length / 3, numbers = new Map(), owner = new Int32Array(count), parts = [];
  for (let t = 0; t < count; t++) {
    const key = partOf(surface[t * 3]);
    if (!numbers.has(key)) numbers.set(key, parts.push({ key, count: 0, over: new Map() }) - 1);
    parts[owner[t] = numbers.get(key)].count++;
  }
  for (const part of parts) [part.faces, part.count] = [new Uint32Array(part.count), 0];
  for (let t = 0; t < count; t++) {
    const part = parts[owner[t]];
    part.faces[part.count++] = t;
  }
  return parts;
}

function tilesOf(P, surface) {
  const count = surface.length / 3, across = Math.min(TILES, Math.max(1, Math.ceil(Math.sqrt(count) / 2))), low = [Infinity, Infinity], high = [-Infinity, -Infinity], tiles = new Map();
  for (const v of surface) for (const k of [0, 1]) {
    low[k] = Math.min(low[k], P[v * 3 + k * 2]);
    high[k] = Math.max(high[k], P[v * 3 + k * 2]);
  }
  const tileOf = (value, k) => Math.min(across - 1, Math.max(0, Math.floor((value - low[k]) / (high[k] - low[k] || 1) * across)));
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [surface[t * 3] * 3, surface[t * 3 + 1] * 3, surface[t * 3 + 2] * 3], [x0, z0, x1, z1] = [tileOf(Math.min(P[a], P[b], P[c]), 0), tileOf(Math.min(P[a + 2], P[b + 2], P[c + 2]), 1), tileOf(Math.max(P[a], P[b], P[c]), 0), tileOf(Math.max(P[a + 2], P[b + 2], P[c + 2]), 1)];
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) (tiles.get(i * across + j) ?? tiles.set(i * across + j, []).get(i * across + j)).push(t);
  }
  return (x0, z0, x1, z1) => {
    const met = [];
    for (let i = tileOf(x0, 0); i <= tileOf(x1, 0); i++) for (let j = tileOf(z0, 1); j <= tileOf(z1, 1); j++) if (tiles.has(i * across + j)) met.push(tiles.get(i * across + j));
    return met;
  };
}

export function layersOf(mesh, reach) {
  const { positions: P, triangles: { surface } } = mesh, partOf = partsWithin(mesh, surface), count = surface.length / 3, F = new Float32Array(count * 9), N = new Float64Array(count * 4), parts = facesByPart(surface, partOf);
  if (parts.length < 2) return { partOf, over: new Map() };
  const owner = new Array(count);
  for (const part of parts) {
    for (const t of part.faces) {
      owner[t] = part;
      const a = surface[t * 3] * 3, b = surface[t * 3 + 1] * 3, c = surface[t * 3 + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], f = t * 9, n = t * 4;
      for (let k = 0; k < 3; k++) F[f + k] = P[a + k];
      F[f + 3] = ux;
      F[f + 4] = uy;
      F[f + 5] = uz;
      F[f + 6] = vx;
      F[f + 7] = vy;
      F[f + 8] = vz;
      N[n] = uy * vz - uz * vy;
      N[n + 1] = uz * vx - ux * vz;
      N[n + 2] = ux * vy - uy * vx;
      N[n + 3] = Math.hypot(N[n], N[n + 1], N[n + 2]);
    }
  }
  const slack = reach * TOUCHING, facesAt = tilesOf(P, surface);
  for (const one of parts) {
    for (const s of Array.from(one.faces.filter((t) => N[t * 4 + 3])).sort((a, b) => N[b * 4 + 3] - N[a * 4 + 3]).slice(0, SAMPLES)) {
      const area = N[s * 4 + 3], wx = -N[s * 4] / area, wy = -N[s * 4 + 1] / area, wz = -N[s * 4 + 2] / area, a = surface[s * 3] * 3, b = surface[s * 3 + 1] * 3, c = surface[s * 3 + 2] * 3;
      const x = P[a] + (P[b] - P[a] + (P[c] - P[a])) / 3, y = P[a + 1] + (P[b + 1] - P[a + 1] + (P[c + 1] - P[a + 1])) / 3, z = P[a + 2] + (P[b + 2] - P[a + 2] + (P[c + 2] - P[a + 2])) / 3;
      const x0 = Math.min(x, x + wx * reach) - slack, x1 = Math.max(x, x + wx * reach) + slack, z0 = Math.min(z, z + wz * reach) - slack, z1 = Math.max(z, z + wz * reach) + slack;
      let least = reach, nearest = -1, under = null;
      for (const faces of facesAt(x0, z0, x1, z1)) {
        for (let i = 0; i < faces.length; i++) {
          const t = faces[i], f = t * 9;
          if (owner[t] === one) continue;
          const ux = F[f + 3], uy = F[f + 4], uz = F[f + 5], vx = F[f + 6], vy = F[f + 7], vz = F[f + 8], hx = wy * vz - wz * vy, hy = wz * vx - wx * vz, hz = wx * vy - wy * vx, det = ux * hx + uy * hy + uz * hz;
          if (det < 1e-14) continue;
          const sx = x - F[f], sy = y - F[f + 1], sz = z - F[f + 2], p = (sx * hx + sy * hy + sz * hz) / det;
          if (p < 0 || p > 1) continue;
          const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, q = (wx * qx + wy * qy + wz * qz) / det;
          if (q < 0 || p + q > 1) continue;
          const far = (vx * qx + vy * qy + vz * qz) / det;
          if (far < 0 || far > least || (far === least && t >= nearest)) continue;
          least = far;
          nearest = t;
          under = owner[t];
        }
      }
      if (!under) continue;
      const met = one.over.get(under) ?? one.over.set(under, { votes: 0, gap: 0 }).get(under);
      met.votes++;
      met.gap += least;
    }
  }
  const over = new Map();
  for (const one of parts) for (const [under, { votes, gap }] of one.over) if (votes > (under.over.get(one)?.votes ?? 0)) (over.get(one.key) ?? over.set(one.key, []).get(one.key)).push([under.key, gap / votes]);
  return { partOf, over };
}

export function layered(mesh, error, { partOf, over }) {
  const lifts = new Map(), out = mesh.positions.slice();
  for (let pass = 0; pass < STACKED; pass++) for (const [key, list] of over) for (const [under, gap] of list) {
    const lift = (lifts.get(under) ?? 0) + error - gap;
    if (gap < error && lift > (lifts.get(key) ?? 0)) lifts.set(key, Math.min(lift, error));
  }
  if (!lifts.size) return mesh;
  for (const v of new Set(mesh.triangles.surface)) {
    const lift = lifts.get(partOf(v)) ?? 0;
    for (let k = 0; k < 3; k++) out[v * 3 + k] += mesh.normals[v * 3 + k] * lift;
  }
  return { ...mesh, positions: out };
}

function sizesOf(P, list, numberOf, count) {
  const areas = new Float64Array(count), boxes = Float64Array.from({ length: count * 6 }, (_, i) => (i % 6 < 3 ? Infinity : -Infinity));
  for (let t = 0; t < list.length; t += 3) {
    const number = numberOf[list[t]], a = list[t] * 3, b = list[t + 1] * 3, c = list[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    areas[number] += Math.sqrt(nx * nx + ny * ny + nz * nz) / 2;
    for (let k = 0; k < 3; k++) {
      const at = number * 6 + k, low = Math.min(P[a + k], P[b + k], P[c + k]), high = Math.max(P[a + k], P[b + k], P[c + k]);
      if (low < boxes[at]) boxes[at] = low;
      if (high > boxes[at + 3]) boxes[at + 3] = high;
    }
  }
  return { areas, boxes };
}

function wholeParts(before, after, error) {
  const was = before.triangles.surface, is = after.triangles.surface, partOf = partsWithin(before, was), P = before.positions, numberOf = new Int32Array(P.length / 3).fill(-1);
  let count = 0, held = 0;
  for (let i = 0; i < was.length; i++) {
    const top = partOf(was[i]);
    if (numberOf[top] < 0) numberOf[top] = count++;
    numberOf[was[i]] = numberOf[top];
  }
  const old = sizesOf(P, was, numberOf, count), now = sizesOf(P, is, numberOf, count), kept = new Uint8Array(count);
  for (let n = 0; n < count; n++) {
    const long = [0, 1, 2].map((k) => old.boxes[n * 6 + 3 + k] - old.boxes[n * 6 + k]), whole = Math.hypot(...long);
    if (whole < error * DOTS || old.areas[n] < whole * error * HAIR) continue;
    if (now.areas[n] > old.areas[n] * WEB || long.some((full, k) => full - (now.boxes[n * 6 + 3 + k] - now.boxes[n * 6 + k]) > Math.max(error * 2, full * SHRUNK))) kept[n] = 1;
  }
  if (!kept.includes(1)) return after;
  const surface = new Uint32Array(was.length + is.length);
  for (const [list, isKept] of [[is, 0], [was, 1]]) for (let t = 0; t < list.length; t += 3) {
    if (kept[numberOf[list[t]]] !== isKept) continue;
    for (let k = 0; k < 3; k++) surface[held++] = list[t + k];
  }
  return { ...after, triangles: { ...after.triangles, surface: surface.slice(0, held) } };
}

function meansOf({ materials, occlusion }) {
  const sums = new Map();
  materials.forEach((row, v) => {
    const sum = sums.get(row) ?? sums.set(row, [0, 0]).get(row);
    sum[0] += occlusion[v];
    sum[1]++;
  });
  return new Map([...sums].map(([row, [sum, count]]) => [row, sum / count]));
}
const calmed = (mesh, error, means) => ({ ...mesh, occlusion: mesh.occlusion.map((open, v) => open + ((means.get(mesh.materials[v]) ?? open) - open) * (error / (error + CALM))) });

const rowsOf = ({ materials }) => [...new Set(materials)].sort((a, b) => a - b);
const trianglesOf = (mesh) => Object.values(mesh.triangles).reduce((sum, list) => sum + list.length / 3, 0);

function solidOf(mesh) {
  const { surface, glass, water, flame } = mesh.triangles, indices = Uint32Array.from([...surface, ...(glass ?? []), ...(water ?? [])]);
  if (!indices.length) return null;
  const wet = new Uint8Array(mesh.positions.length / 3);
  for (const v of water ?? []) wet[v] = 1;
  return encodeSolid({ positions: mesh.positions, wet, indices }, MeshoptEncoder);
}

export function facedAgain(mesh) {
  const { positions: P, normals: N, triangles: { surface } } = mesh, indices = surface.slice(), count = P.length / 3, extra = [], turned = [];
  for (let t = 0; t < surface.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => surface[t + k] * 3), n = cross([0, 1, 2].map((k) => P[b + k] - P[a + k]), [0, 1, 2].map((k) => P[c + k] - P[a + k])), long = Math.hypot(...n);
    if (!long) continue;
    [a, b, c].forEach((v, k) => {
      if ((n[0] * N[v] + n[1] * N[v + 1] + n[2] * N[v + 2]) / (long * (Math.hypot(N[v], N[v + 1], N[v + 2]) || 1)) >= FACING) return;
      indices[t + k] = count + extra.length;
      extra.push(v / 3);
      turned.push(n[0] / long, n[1] / long, n[2] / long);
    });
  }
  if (!extra.length) return mesh;
  const all = Uint32Array.from({ length: count + extra.length }, (_, v) => (v < count ? v : extra[v - count])), out = { ...mesh, ...takenAt(mesh, all), triangles: { ...mesh.triangles, surface: indices } };
  out.normals.set(turned, count * 3);
  return out;
}

function foldedFar(mesh) {
  const { surface, leaves, glass, water, flame } = mesh.triangles;
  return { ...mesh, triangles: { leaves: leaves ?? new Uint32Array(0), water: water ?? new Uint32Array(0), surface: Uint32Array.from([surface, glass, flame].flatMap((list) => [...(list ?? [])])) } };
}

function closedPanes(mesh, panes) {
  const materials = mesh.materials.slice();
  for (const v of mesh.triangles.glass ?? []) materials[v] = panes[mesh.materials[v]] ?? mesh.materials[v];
  return { ...mesh, materials };
}

function packed(chain) {
  const levels = [];
  for (const { mesh, error } of chain) {
    const triangles = trianglesOf(mesh);
    if (levels.length && !triangles) break;
    if (levels.length && triangles > levels.at(-1).triangles * KEPT_OF) continue;
    levels.push({ bytes: encodeMesh(compacted(mesh), MeshoptEncoder), error, triangles });
  }
  return levels;
}

function crystalPart({ recipe, seed, tint, at, turn = 0, height }, row) {
  const grown = grownCrystal(recipe, seed, tint), k = height / grown.meta.height, matrix = new Matrix4().compose(new Vector3(...at), new Quaternion().setFromAxisAngle(UP, (turn * Math.PI) / 180), new Vector3(k, k, k)), point = new Vector3();
  const positions = grown.positions.slice(), normals = grown.normals.slice();
  for (let i = 0; i < positions.length; i += 3) {
    point.fromArray(positions, i).applyMatrix4(matrix).toArray(positions, i);
    point.fromArray(normals, i).transformDirection(matrix).toArray(normals, i);
  }
  return { program: 'glass', row, positions, normals, uvs: new Float32Array(positions.length / 3 * 2), colours: inBytes(grown.colors, 3), indices: Uint32Array.from(grown.indices) };
}

function modelPart({ positions, normals: given, uvs, colours, occlusion, indices }, { program, row, laid, uvBy = 1, colours: colouring }) {
  const normals = given ?? smoothNormals(positions, indices), painted = colours && colouring === 'mesh' ? inBytes(colours.values, colours.width) : null, open = occlusion && Uint8Array.from(occlusion, byteOf);
  if (!laid || !uvs) return { program, row, ...laidByWidest({ positions, normals, colours: painted, occlusion: open, indices }) };
  return { program, row, positions, normals, uvs: uvBy === 1 ? uvs : uvs.map((v) => v * uvBy), colours: painted, occlusion: open, indices };
}

function fartherOf(chain, diagonal, box) {
  const { mesh } = chain[0], whole = trianglesOf(mesh);
  if ((mesh.triangles.leaves?.length ?? 0) / 3 > whole * LEAFY) return [chain[0], ...thinnedLevels(mesh, diagonal, simplified)];
  const last = chain.at(-1);
  const means = meansOf(mesh), own = chain.map(({ mesh: one, error }) => ({ mesh: error ? calmed(one, error, means) : one, error }));
  if (trianglesOf(last.mesh) < FEWEST) return trueErrors(own, box, diagonal);
  const layers = layersOf(last.mesh, FARTHER.at(-1) * diagonal);
  let far = last.mesh;
  return trueErrors([...own, ...FARTHER.map((share) => share * diagonal).filter((error) => error > last.error).map((error) => {
    const next = simplified(far, error, { loose: Infinity });
    far = error > WHOLE_SHARE * diagonal ? next : wholeParts(far, next, error);
    const one = calmed(layered(far, error, layers), error, means);
    return { mesh: error > FAR_SHARE * diagonal ? foldedFar(facedAgain(one)) : facedAgain(one), error };
  })], box, diagonal);
}

function packModel({ file, looks, errors, height, crystals, crystalRow }) {
  const glb = openGlb(file), parts = partsOf(glb);
  const heightOf = (list) => list.reduce(([low, high], { positions }) => { for (let i = 1; i < positions.length; i += 3) { low = Math.min(low, positions[i]); high = Math.max(high, positions[i]); } return [low, high]; }, [Infinity, -Infinity]);
  const levelAt = (level) => parts.map((part) => ({ ...modelPart((part.shapes[level] ?? part.shapes.at(-1))(), looks[part.look]) }));
  parts.forEach((part) => { part.look = glb.json.materials.indexOf(part.material); });
  let factor = 1;
  if (height) {
    const [low, high] = heightOf(levelAt(0));
    factor = height / (high - low);
  }
  const grown = crystals.map((crystal) => crystalPart(crystal, crystalRow)), figured = new Set(looks.filter((look) => look.figured).map(({ row }) => row));
  const meshes = errors.flatMap((error, level) => {
    if (level && parts.every(({ shapes }) => shapes.length <= level)) return [];
    const list = levelAt(level);
    if (factor !== 1) for (const { positions } of list) for (let i = 0; i < positions.length; i++) positions[i] *= factor;
    return [{ mesh: { ...gathered([...list, ...grown]), figured }, error }];
  });
  const box = boxOf(meshes[0].mesh), diagonal = Math.hypot(...[0, 1, 2].map((k) => box[k + 3] - box[k]));
  return { box, rows: rowsOf(meshes[0].mesh), levels: packed(fartherOf(meshes.map(({ mesh, error }) => ({ mesh, error: error * diagonal })), diagonal, box)), solid: solidOf(meshes.at(-1).mesh) };
}

const numbered = (mesh) => ({ ...mesh, origin: Uint32Array.from({ length: mesh.positions.length / 3 }, (_, v) => v) });

function blocksOf(whole, { metres, triangles: least }) {
  const box = boxOf(whole), parts = metres.map((wide, a) => Math.max(1, Math.round((box[a + 3] - box[a]) / wide)));
  if (trianglesOf(whole) < least || parts.every((n) => n === 1)) return [numbered(whole)];
  const count = whole.positions.length / 3, P = whole.positions, same = MeshoptSimplifier.generatePositionRemap(P, 3), owner = new Int32Array(count).fill(-1), shared = whole.locks?.slice() ?? new Uint8Array(count), most = parts[0] * parts[1] * parts[2], locks = new Uint8Array(count);
  const blockOf = (a, b, c) => {
    let block = 0;
    for (let axis = 2; axis >= 0; axis--) {
      const share = ((P[a * 3 + axis] + P[b * 3 + axis] + P[c * 3 + axis]) / 3 - box[axis]) / (box[axis + 3] - box[axis] || 1);
      block = block * parts[axis] + Math.min(parts[axis] - 1, Math.max(0, Math.floor(share * parts[axis])));
    }
    return block;
  };
  const lists = Array.from({ length: most }, () => ({}));
  for (const program of PROGRAMS) {
    const list = whole.triangles[program], blocks = new Uint32Array(list.length / 3), sizes = new Uint32Array(most);
    for (let t = 0; t < blocks.length; t++) {
      const block = blocks[t] = blockOf(list[t * 3], list[t * 3 + 1], list[t * 3 + 2]);
      sizes[block] += 3;
      for (let k = 0; k < 3; k++) {
        const v = same[list[t * 3 + k]];
        if (owner[v] < 0) owner[v] = block;
        else if (owner[v] !== block) shared[v] = LOCKED;
      }
    }
    lists.forEach((own, block) => { own[program] = new Uint32Array(sizes[block]); });
    sizes.fill(0);
    for (let t = 0; t < blocks.length; t++) {
      const block = blocks[t], own = lists[block][program];
      for (let k = 0; k < 3; k++) own[sizes[block]++] = list[t * 3 + k];
    }
  }
  for (let v = 0; v < count; v++) locks[v] = shared[same[v]];
  const locked = numbered({ ...whole, locks });
  return lists.filter((triangles) => PROGRAMS.some((program) => triangles[program].length)).map((triangles) => compacted({ ...locked, triangles }));
}

function chainOf(whole, errors) {
  const chain = [];
  let mesh = whole;
  for (const error of errors) {
    mesh = compacted(wholeParts(mesh, simplified(mesh, error), error));
    chain.push({ mesh, error });
  }
  return chain;
}

const levelsOf = (chain, panes) => packed(chain.map(({ mesh, error }) => ({ mesh: error > FAR ? foldedFar(facedAgain(closedPanes(mesh, panes))) : mesh, error })));
const sourceOf = (chain) => chain.findLast(({ error }) => error <= SOURCE_ERROR).mesh;

function blockLevels(block, errors, panes) {
  const parts = blocksOf(block, PART), chains = parts.map((part) => chainOf(part, parts.length === 1 ? errors : errors.filter((error) => error <= PART_ERROR))), entry = (mesh, chain) => ({ box: boxOf(mesh), rows: rowsOf(mesh), levels: levelsOf(chain, panes), parts: 0 });
  const source = putBack(block, chains.map(sourceOf)), entries = parts.map((part, k) => entry(part, chains[k]));
  return { source, entries: parts.length === 1 ? entries : [{ ...entry(block, chainOf(source, errors.filter((error) => error >= PART_ERROR))), parts: parts.length }, ...entries] };
}

function packCell({ parts, walls, crystals, errors, panes }) {
  const whole = gathered([...parts, ...crystals.map((crystal) => crystalPart(crystal, crystal.row))]), split = whole.positions.length ? blocksOf(whole, BLOCK) : [], isSplit = split.length > 1 || (split.length && trianglesOf(whole) > BLOCK.triangles && blocksOf(whole, PART).length > 1);
  const chain = split.length && !isSplit ? chainOf(whole, errors) : [], blocks = isSplit ? split.map((mesh) => blockLevels(mesh, errors, panes)) : [];
  const source = isSplit ? putBack(whole, blocks.map(({ source: one }) => one)) : chain.length ? sourceOf(chain) : whole, { surface, water } = source.triangles;
  const coarse = surface.length ? MeshoptSimplifier.simplify(surface, source.positions, 3, 0, SOLID_ERROR, ['ErrorAbsolute', 'Prune', 'Permissive'])[0] : surface;
  const stood = Object.entries({ surface: coarse, water }).map(([program, indices]) => ({ program, row: 0, positions: source.positions, normals: source.normals, uvs: source.uvs, indices }));
  return { box: whole.positions.length ? boxOf(whole) : null, rows: rowsOf(whole), levels: chain.length ? levelsOf(chain, panes) : [], blocks: blocks.flatMap(({ entries }) => entries), solid: solidOf(gathered([...stood, ...walls])), from: trianglesOf(whole) };
}

export const packShape = (job) => (job.file ? packModel(job) : packCell(job));