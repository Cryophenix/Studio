import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { fileURLToPath } from 'node:url';
import { PROGRAMS, encodeMesh, encodeSolid } from '../../engine/world/format.js';
import { serveJobs } from '../bake/pool.mjs';
import { grownCrystal } from '../../made/crystals/grown.mjs';
import { openGlb, partsOf } from './glb.mjs';
import { thinnedLevels } from './thinning.mjs';

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
MeshoptSimplifier.useExperimentalFeatures = true;

export const SHAPES = fileURLToPath(import.meta.url);
export const ROLE = 'world';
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
const LIFTED = 1.5;
const CALM = 0.01;
const BAR = 0.6;
const WEB = 1.8;
const FLAT = 0.9;
const SOURCE_ERROR = 0.02;
const SOLID_ERROR = 0.03;
const STILL = 255;
const NORMAL_WEIGHT = 0.03;
const UV_WEIGHT = 0.5;
const COLOUR_WEIGHT = 0.05;
const ATTRIBUTES = 8;
const WEIGHTS = [NORMAL_WEIGHT, NORMAL_WEIGHT, NORMAL_WEIGHT, UV_WEIGHT, UV_WEIGHT, COLOUR_WEIGHT, COLOUR_WEIGHT, COLOUR_WEIGHT];
const LOOSE_WEIGHTS = [0.01, 0.01, 0.01, 0, 0, 0.02, 0.02, 0.02];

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

function gathered(parts) {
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

function compacted(mesh) {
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

function boxOf({ positions }) {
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

function simplified(mesh, error, { loose = LOOSE } = {}) {
  const indices = mesh.triangles.surface, count = mesh.positions.length / 3;
  const glass = mesh.triangles.glass?.length ? MeshoptSimplifier.simplify(mesh.triangles.glass, mesh.positions, 3, 0, error, ['ErrorAbsolute', 'Prune', ...(error > loose ? ['Permissive'] : [])])[0] : mesh.triangles.glass;
  if (!indices.length) return { ...mesh, triangles: { ...mesh.triangles, ...(glass && { glass }) } };
  const attributes = new Float32Array(count * ATTRIBUTES);
  for (let v = 0; v < count; v++) {
    for (let k = 0; k < 3; k++) attributes[v * ATTRIBUTES + k] = mesh.normals[v * 3 + k];
    for (let k = 0; k < 2; k++) attributes[v * ATTRIBUTES + 3 + k] = mesh.uvs[v * 2 + k];
    for (let k = 0; k < 3; k++) attributes[v * ATTRIBUTES + 5 + k] = mesh.colours[v * 4 + k] / 255;
  }
  const scale = MeshoptSimplifier.getScale(mesh.positions, 3), weights = (error > loose ? LOOSE_WEIGHTS : WEIGHTS).map((weight) => weight / scale);
  const edges = error > KEEPS_SEAMS ? edgesOfMaterials(mesh) : mesh.locks ? new Uint8Array(count) : null;
  if (mesh.locks && edges) for (let v = 0; v < count; v++) edges[v] |= mesh.locks[v];
  const [surface] = MeshoptSimplifier.simplifyWithAttributes(indices, mesh.positions, 3, attributes, ATTRIBUTES, weights, edges, 0, error, ['ErrorAbsolute', 'Prune', ...(error > KEEPS_SEAMS ? ['Permissive'] : [])]);
  return { ...mesh, triangles: { ...mesh.triangles, surface, ...(glass && { glass }) } };
}

function lifted(mesh, error) {
  const { positions, normals, materials, triangles: { surface } } = mesh, areas = new Map(), P = positions;
  for (let t = 0; t < surface.length; t += 3) {
    const [a, b, c] = [surface[t] * 3, surface[t + 1] * 3, surface[t + 2] * 3], u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]), row = materials[surface[t]];
    areas.set(row, (areas.get(row) ?? 0) + Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]));
  }
  const order = [...areas.entries()].sort((a, b) => b[1] - a[1]).map(([row]) => row);
  if (order.length < 2) return mesh;
  const out = positions.slice();
  for (const v of new Set(surface)) if (materials[v] !== order[0]) for (let k = 0; k < 3; k++) out[v * 3 + k] += normals[v * 3 + k] * error * LIFTED;
  return { ...mesh, positions: out };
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

function foldedFar(mesh) {
  const { surface, leaves, glass, water, flame } = mesh.triangles;
  return { ...mesh, triangles: { leaves: leaves ?? new Uint32Array(0), surface: Uint32Array.from([surface, glass, water, flame].flatMap((list) => [...(list ?? [])])) } };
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

function fartherOf(chain, diagonal) {
  const { mesh } = chain[0], whole = trianglesOf(mesh);
  if ((mesh.triangles.leaves?.length ?? 0) / 3 > whole * LEAFY) return [chain[0], ...thinnedLevels(mesh, diagonal, simplified)];
  const last = chain.at(-1);
  const means = meansOf(mesh), fit = (one, error) => calmed(lifted(one, error), error, means), own = chain.map(({ mesh: one, error }) => ({ mesh: error ? fit(one, error) : one, error }));
  if (trianglesOf(last.mesh) < FEWEST) return own;
  return [...own, ...FARTHER.map((share) => share * diagonal).filter((error) => error > last.error).map((error) => ({ mesh: fit(simplified(last.mesh, error, { loose: Infinity }), error), error })).map(({ mesh: far, error }) => ({ mesh: error > FAR_SHARE * diagonal ? foldedFar(far) : far, error }))];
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
  const grown = crystals.map((crystal) => crystalPart(crystal, crystalRow));
  const meshes = errors.flatMap((error, level) => {
    if (level && parts.every(({ shapes }) => shapes.length <= level)) return [];
    const list = levelAt(level);
    if (factor !== 1) for (const { positions } of list) for (let i = 0; i < positions.length; i++) positions[i] *= factor;
    return [{ mesh: gathered([...list, ...grown]), error }];
  });
  const box = boxOf(meshes[0].mesh), diagonal = Math.hypot(...[0, 1, 2].map((k) => box[k + 3] - box[k]));
  return { box, rows: rowsOf(meshes[0].mesh), levels: packed(fartherOf(meshes.map(({ mesh, error }) => ({ mesh, error: error * diagonal })), diagonal)), solid: solidOf(meshes.at(-1).mesh) };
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

function withoutWebs(before, after) {
  const { surface } = before.triangles, P = before.positions, same = MeshoptSimplifier.generatePositionRemap(P, 3), up = Uint32Array.from(same);
  const top = (v) => {
    let at = v;
    while (up[at] !== at) at = up[at] = up[up[at]];
    return at;
  };
  for (let t = 0; t < surface.length; t += 3) for (const k of [1, 2]) {
    const a = top(same[surface[t]]), b = top(same[surface[t + k]]);
    if (a !== b) up[a] = b;
  }
  const shapesOf = (list) => {
    const found = new Map();
    for (let t = 0; t < list.length; t += 3) {
      const key = top(same[list[t]]), one = found.get(key) ?? found.set(key, { area: 0, wide: 0, sum: [0, 0, 0] }).get(key), [a, b, c] = [0, 1, 2].map((k) => list[t + k] * 3), u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]].map((x) => x / 2), area = Math.hypot(...n), longest = Math.max(Math.hypot(...u), Math.hypot(...v), Math.hypot(...u.map((x, k) => v[k] - x)));
      one.area += area;
      one.wide += (area * 2 * area) / (longest || 1);
      n.forEach((x, k) => { one.sum[k] += x; });
    }
    return found;
  };
  const was = shapesOf(surface), is = shapesOf(after.triangles.surface), webs = new Set();
  for (const [key, { area, wide }] of is) if (wide / area > (was.get(key).wide / was.get(key).area) * WEB && was.get(key).wide / was.get(key).area < BAR) webs.add(key);
  if (!webs.size) return after;
  const isFlat = (key) => Math.hypot(...was.get(key).sum) > was.get(key).area * FLAT, ownKey = (list, i) => top(same[list[i - (i % 3)]]);
  const kept = surface.filter((_, i, list) => webs.has(ownKey(list, i)) && isFlat(ownKey(list, i))), rest = after.triangles.surface.filter((_, i, list) => !webs.has(ownKey(list, i)));
  return { ...after, triangles: { ...after.triangles, surface: Uint32Array.from([...rest, ...kept]) } };
}

function chainOf(whole, errors) {
  const chain = [];
  let mesh = whole;
  for (const error of errors) {
    mesh = compacted(error > PART_ERROR ? withoutWebs(mesh, simplified(mesh, error)) : simplified(mesh, error));
    chain.push({ mesh, error });
  }
  return chain;
}

const levelsOf = (chain) => packed(chain.map(({ mesh, error }) => ({ mesh: error > FAR ? foldedFar(mesh) : mesh, error })));
const sourceOf = (chain) => chain.findLast(({ error }) => error <= SOURCE_ERROR).mesh;

function blockLevels(block, errors) {
  const parts = blocksOf(block, PART), chains = parts.map((part) => chainOf(part, parts.length === 1 ? errors : errors.filter((error) => error <= PART_ERROR))), entry = (mesh, chain) => ({ box: boxOf(mesh), rows: rowsOf(mesh), levels: levelsOf(chain), parts: 0 });
  const source = putBack(block, chains.map(sourceOf)), entries = parts.map((part, k) => entry(part, chains[k]));
  return { source, entries: parts.length === 1 ? entries : [{ ...entry(block, chainOf(source, errors.filter((error) => error >= PART_ERROR))), parts: parts.length }, ...entries] };
}

function packCell({ parts, walls, crystals, errors }) {
  const whole = gathered([...parts, ...crystals.map((crystal) => crystalPart(crystal, crystal.row))]), split = whole.positions.length ? blocksOf(whole, BLOCK) : [], isSplit = split.length > 1 || (split.length && trianglesOf(whole) > BLOCK.triangles && blocksOf(whole, PART).length > 1);
  const chain = split.length && !isSplit ? chainOf(whole, errors) : [], blocks = isSplit ? split.map((mesh) => blockLevels(mesh, errors)) : [];
  const source = isSplit ? putBack(whole, blocks.map(({ source: one }) => one)) : chain.length ? sourceOf(chain) : whole, { surface, water } = source.triangles;
  const coarse = surface.length ? MeshoptSimplifier.simplify(surface, source.positions, 3, 0, SOLID_ERROR, ['ErrorAbsolute', 'Prune', 'Permissive'])[0] : surface;
  const stood = Object.entries({ surface: coarse, water }).map(([program, indices]) => ({ program, row: 0, positions: source.positions, normals: source.normals, uvs: source.uvs, indices }));
  return { box: whole.positions.length ? boxOf(whole) : null, rows: rowsOf(whole), levels: chain.length ? levelsOf(chain) : [], blocks: blocks.flatMap(({ entries }) => entries), solid: solidOf(gathered([...stood, ...walls])), from: trianglesOf(whole) };
}

export const packShape = (job) => (job.file ? packModel(job) : packCell(job));

serveJobs(ROLE, packShape);
