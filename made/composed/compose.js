import { Mesh } from './mesh.js';
import { BUILDERS, outlineOf } from './parts.js';
import { FINISHES, REGION_WORDS } from '../../engine/models/regionWords.js';
import { IDENTITY, add, at, moved, scaled, seedOf, seedWith, seeded, then, turned } from './space.js';
import { grownCrystal } from '../crystals/grown.mjs';

const LEVELS = [0, 1, 2];
const ERRORS = [0.003, 0.012];
const OCCLUSION_REACH = 0.035;
const FRONTS = { '+Z': IDENTITY, '+X': turned([0, 90, 0]) };
const MIRRORS = { x: [[1, 1, 1], [-1, 1, 1]], z: [[1, 1, 1], [1, 1, -1]], xz: [[1, 1, 1], [-1, 1, 1], [1, 1, -1], [-1, 1, -1]] };
const SHAPED = ['outline', 'path'];
const GRAINED = new Set(['wood', 'paint', 'iron', 'silk']);
const LOG = { along: 4, across: [0.08, 0.3] };

function regionsOf(materials, where) {
  if (!materials || typeof materials !== 'object') throw new Error(`${where}: "materials" names each material key and its region word`);
  return Object.fromEntries(Object.entries(materials).map(([key, spec]) => {
    const region = typeof spec === 'string' ? { material: spec } : { material: spec.region, ...(spec.colour && { colour: spec.colour }), ...(spec.roughness !== undefined && { roughness: spec.roughness }), ...(spec.finish && { finish: spec.finish }), ...(spec.set && { set: spec.set }), ...(spec.figure && { figure: spec.figure }), ...(spec.slide !== undefined && { slide: spec.slide }), ...(spec.glow && { glow: spec.glow }) };
    if (!REGION_WORDS[region.material]) throw new Error(`${where}: material ${key} is ${JSON.stringify(region.material)}, not one of ${Object.keys(REGION_WORDS).join(', ')}`);
    if (region.finish && !FINISHES[region.finish]) throw new Error(`${where}: material ${key} has finish ${JSON.stringify(region.finish)}, not one of ${Object.keys(FINISHES).join(', ')}`);
    if (region.figure && region.finish !== 'damask') throw new Error(`${where}: material ${key} has a figure colour, which only a damask finish weaves`);
    return [key, { ...region, ...((GRAINED.has(region.material) || region.finish) && { grained: true }) }];
  }));
}

const AROUND = { x: (a) => [a, 0, 0], y: (a) => [0, a, 0], z: (a) => [0, 0, a] };

function spunAround(entry) {
  if (!entry.around) return [IDENTITY];
  const around = Array.isArray(entry.around) ? entry.around : [entry.around];
  const [count, second = 'y', third = 360] = around, axis = typeof second === 'number' ? 'y' : second, span = typeof second === 'number' ? 360 : third, offset = typeof second === 'number' ? second : 0, angle = AROUND[axis];
  if (!angle || !(count >= 1)) throw new Error(`around is ${JSON.stringify(entry.around)}, not n, [n, start degrees] or [n, x|y|z, degrees]`);
  const step = span >= 360 ? span / count : count > 1 ? span / (count - 1) : 0, start = span >= 360 ? offset : -span / 2;
  return Array.from({ length: count }, (_, i) => turned(angle(start + i * step)));
}

function copiesOf(entry) {
  const rotate = then(scaled(Array.isArray(entry.scale) ? entry.scale : [1, 1, 1]), turned(entry.rotate ?? [0, 0, 0])), at = entry.at ?? [0, 0, 0], offsets = [[0, 0, 0]];
  for (const [axis, [count, step]] of Object.entries(entry.repeat ?? {})) {
    const k = 'xyz'.indexOf(axis), grown = [];
    for (const offset of offsets) for (let i = 0; i < count; i++) { const o = offset.slice(); o[k] += (i - (count - 1) / 2) * step; grown.push(o); }
    offsets.splice(0, offsets.length, ...grown);
  }
  const mirrors = entry.mirror ? MIRRORS[entry.mirror] : [[1, 1, 1]];
  if (!mirrors) throw new Error(`mirror is ${JSON.stringify(entry.mirror)}, not x, z or xz`);
  const spins = spunAround(entry);
  return mirrors.flatMap((mirror) => offsets.flatMap((offset) => spins.map((spin) => then(then(then(rotate, moved(add(at, offset))), spin), scaled(mirror)))));
}

function resolved(entry, q, materials, where) {
  const spec = { ...entry };
  for (const key of SHAPED) if (spec[key] && !Array.isArray(spec[key])) spec[key] = outlineOf(spec[key], q);
  for (const [key, value] of Object.entries(spec)) {
    if (typeof value === 'string' && ['material', 'paint', 'wood', 'pull', 'label', 'card', 'barrel', 'plate'].includes(key) && !materials[value]) throw new Error(`${where}: ${key} ${value} is not in "materials"`);
  }
  for (const material of spec.kind === 'row' ? spec.materials ?? [] : []) if (!materials[material]) throw new Error(`${where}: row material ${material} is not in "materials"`);
  if (spec.kind === 'row' && spec.trim && !materials[spec.trim]) throw new Error(`${where}: trim ${spec.trim} is not in "materials"`);
  if (spec.piping?.material && !materials[spec.piping.material]) throw new Error(`${where}: piping material ${spec.piping.material} is not in "materials"`);
  for (const band of [...(spec.lands ?? []), ...(spec.lines ?? [])]) if (!materials[band[band.length - 1]]) throw new Error(`${where}: band material ${band[band.length - 1]} is not in "materials"`);
  return spec;
}

function printAll(mesh, prints, q, materials, where) {
  for (const { material, outline, axis = '+z', at = [0, 0], turn = 0, on = null, over = null, cell = 0, upto } of prints) {
    if (upto !== undefined && q > upto) continue;
    if (!materials[material]) throw new Error(`${where}: print material ${material} is not in "materials"`);
    if (on && !materials[on]) throw new Error(`${where}: print on ${on}, which is not in "materials"`);
    const k = 'xyz'.indexOf(axis.slice(-1)), sign = axis.startsWith('-') ? -1 : 1;
    if (k < 0) throw new Error(`${where}: print axis is ${JSON.stringify(axis)}, not +x, -x, +y, -y, +z or -z`);
    const c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180);
    const shape = outlineOf(outline, q).map(([u, v]) => [at[0] + u * c - v * s, at[1] + u * s + v * c]);
    mesh.print(material, k, sign, shape, { on, over, cell });
  }
}

function logOf(seed) {
  const random = seeded(seed), across = () => (random() < 0.5 ? -1 : 1) * (LOG.across[0] + random() * (LOG.across[1] - LOG.across[0]));
  return [random() * LOG.along, across(), across()];
}

function placeAll(target, entries, matrix, q, context, trail, own) {
  entries.forEach((entry, n) => {
    const where = `${trail}.parts[${n}]${entry.name ? ` (${entry.name})` : ''}`, seedAt = (copy) => seedWith(seedWith(own, n), copy);
    if (entry.upto !== undefined && q > entry.upto) return;
    const copies = copiesOf(entry).map((local) => then(local, matrix));
    if (entry.kind === 'group' && entry.prints) {
      const inner = new Mesh();
      placeAll(inner, entry.parts ?? [], IDENTITY, q, context, where, 0);
      printAll(inner, entry.prints, q, context.materials, where);
      copies.forEach((copy, c) => target.place(inner, copy, { seed: seedAt(c) }));
      return;
    }
    if (entry.kind === 'group') {
      copies.forEach((copy, c) => placeAll(target, entry.parts ?? [], copy, q, context, where, seedAt(c)));
      return;
    }
    const builder = BUILDERS[entry.kind];
    if (!builder) throw new Error(`${where}: kind ${JSON.stringify(entry.kind)} is not one of group, ${Object.keys(BUILDERS).join(', ')}`);
    const spec = resolved(entry, q, context.materials, where);
    if (entry.kind === 'model') spec.triangles = context.trianglesOf(entry.asset, q);
    const part = builder(spec, q);
    for (const { material, axis, from, to } of entry.bands ?? []) {
      if (!context.materials[material]) throw new Error(`${where}: band material ${material} is not in "materials"`);
      part.band(material, 'xyz'.indexOf(axis), from, to);
    }
    printAll(part, entry.prints ?? [], q, context.materials, where);
    copies.forEach((copy, c) => {
      const seed = seedAt(c), log = logOf(seed);
      target.place(part, copy, { seed, grain: (g) => add(g, log) });
    });
  });
}

function crystalIn(crystal, front, where) {
  const { recipe, seed, tint, at: spot, turn = 0, height } = crystal;
  if (!recipe || !Number.isFinite(seed) || !Array.isArray(spot) || !(height > 0)) throw new Error(`${where}: a crystal is { recipe, seed, tint, at: [x, y, z], turn, height }`);
  const grown = grownCrystal(recipe, seed, tint), k = height / grown.meta.height, own = then(then(scaled([k, k, k]), turned([0, turn, 0])), moved(spot)), whole = then(own, front);
  const P = grown.positions, corners = [];
  for (let i = 0; i < P.length; i += 3) corners.push(at(whole, [P[i], P[i + 1], P[i + 2]]));
  const yaw = Math.atan2(-front[2], front[0]) * (180 / Math.PI), placedAt = at(front, spot).map((v) => Number(v.toFixed(4)));
  return { corners, triangles: grown.meta.triangles, placed: { recipe, seed, ...(tint && { tint }), at: placedAt, turn: Number((turn + yaw).toFixed(3)), height } };
}

export function composed(id, description, trianglesOf) {
  const front = FRONTS[description.front ?? '+Z'];
  const file = `composed/${id}.json`;
  if (!front) throw new Error(`${file}: front is ${JSON.stringify(description.front)}, not +Z or +X`);
  const regions = regionsOf(description.materials, file), words = Object.fromEntries(Object.entries(regions).map(([key, region]) => [key, region.material]));
  const levels = [];
  for (const q of LEVELS) {
    const mesh = new Mesh();
    placeAll(mesh, description.parts ?? [], front, q, { materials: regions, trianglesOf }, file, seedOf(id));
    levels.push(mesh.finish(OCCLUSION_REACH, words, levels[0]));
  }
  const crystals = (description.crystals ?? []).map((crystal, n) => crystalIn(crystal, front, `${file}: crystals[${n}]`));
  const min = levels[0].bounds.min.slice(), max = levels[0].bounds.max.slice();
  for (const { corners } of crystals) for (const corner of corners) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], corner[a]); max[a] = Math.max(max[a], corner[a]); }
  const diagonal = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  return {
    levels,
    crystals: crystals.map(({ placed }) => placed),
    crystalTriangles: crystals.reduce((sum, { triangles }) => sum + triangles, 0),
    errors: [0, ...ERRORS.map((error) => error / diagonal)],
    regions,
    extent: [max[0] - min[0], max[2] - min[2], max[1] - min[1]],
    foot: [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2],
    triangles: levels.map((level) => level.triangles),
  };
}
