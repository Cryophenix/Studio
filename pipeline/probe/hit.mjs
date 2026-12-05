import { modelReader, placedMatrix } from '../bake/nodes.mjs';
import { PROJECT } from '../../config.mjs';
import { assetAt } from '../../engine/catalogue/files.mjs';
import { assetIdOf } from '../../engine/catalogue/piece.js';
import { codeKindOf } from '../../engine/catalogue/source.mjs';
import { placed } from '../export/glb.mjs';
import { assetSizeOf, isolationOnDisk } from '../../engine/scene/disk.mjs';
import { isProp, placedProp } from '../../engine/scene/nodes.js';
import { drawnMeshes } from '../../engine/scene/places.js';
import { geometryOnDisk } from '../../engine/scene/places.mjs';
import { setFor, slotOf } from '../../engine/render/slots.js';

const EPSILON = 1e-9;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const along = (origin, direction, t) => origin.map((value, k) => value + direction[k] * t);

function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i]);
    max[i % 3] = Math.max(max[i % 3], positions[i]);
  }
  return { min, max };
}

function rayBox(origin, direction, { min, max }) {
  let near = -Infinity, far = Infinity;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(direction[k]) < EPSILON) {
      if (origin[k] < min[k] || origin[k] > max[k]) return null;
      continue;
    }
    const a = (min[k] - origin[k]) / direction[k], b = (max[k] - origin[k]) / direction[k];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far && far >= 0 ? Math.max(near, 0) : null;
}

function rayTriangle(origin, direction, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), p = cross(direction, ac), det = dot(ab, p);
  if (Math.abs(det) < EPSILON) return null;
  const s = sub(origin, a), u = dot(s, p) / det;
  if (u < 0 || u > 1) return null;
  const q = cross(s, ab), v = dot(direction, q) / det;
  if (v < 0 || u + v > 1) return null;
  const t = dot(ac, q) / det;
  return t > EPSILON ? t : null;
}

function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return along(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return along(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return along(b, sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)));
  const total = 1 / (va + vb + vc);
  return along(along(a, ab, vb * total), ac, vc * total);
}

const corner = (positions, index) => [positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]];

function boxSurface({ min, max }) {
  const x = [min[0], max[0]], y = [min[1], max[1]], z = [min[2], max[2]];
  const positions = [], indices = [];
  for (const [i, j, k] of [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]) positions.push(x[i], y[j], z[k]);
  for (const [a, b, c, d] of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]]) indices.push(a, b, c, a, c, d);
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

function propBox(prop, size) {
  const [length, depth, height] = size.map((value, k) => value * prop.scale[k]);
  const turn = (prop.turn * Math.PI) / 180, halfX = (Math.abs(Math.cos(turn)) * length + Math.abs(Math.sin(turn)) * depth) / 2, halfY = (Math.abs(Math.sin(turn)) * length + Math.abs(Math.cos(turn)) * depth) / 2;
  const level = prop.level ?? 0;
  return { min: [prop.at[0] - halfX, level, prop.at[1] - halfY], max: [prop.at[0] + halfX, level + height, prop.at[1] + halfY] };
}

export async function surfacesOf(path, content = PROJECT.content) {
  const { isolation } = isolationOnDisk(path);
  const readModel = modelReader(content), sizeOf = assetSizeOf(content), surfaces = [];
  for (const place of isolation.places) {
    for (const entry of place.children.filter(isProp)) {
      const prop = placedProp(entry), asset = assetAt(content, assetIdOf(prop.asset));
      const about = { kind: 'prop', node: prop.path, asset: prop.asset, family: asset?.family ?? null };
      const { model, why } = codeKindOf(prop.asset) ? { why: 'built by the prop source in a page' } : readModel(prop.asset);
      if (model) {
        const matrix = placedMatrix(prop);
        for (const part of model.parts) {
          const world = placed(part, matrix), positions = world.attributes.POSITION.values, material = model.materials[part.material]?.name ?? null;
          surfaces.push({ ...about, part: part.source, material, slot: slotOf(assetIdOf(prop.asset), part.source, material), positions, indices: world.indices, bounds: boundsOf(positions) });
        }
        continue;
      }
      const size = sizeOf(prop.asset);
      if (!size) continue;
      const box = propBox(prop, size);
      surfaces.push({ ...about, part: null, material: null, slot: null, boxOnly: why, ...boxSurface(box), bounds: box });
    }
    for (const mesh of drawnMeshes(await geometryOnDisk(place))) {
      surfaces.push({ kind: 'place', node: `${place.path}:${mesh.layer}`, asset: null, family: null, part: mesh.layer, material: mesh.name, slot: slotOf(null, mesh.name, mesh.name), solid: mesh.solid, positions: mesh.positions, indices: mesh.indices, bounds: boundsOf(mesh.positions) });
    }
  }
  return { isolation, surfaces };
}

export function hitsAlong(surfaces, origin, direction) {
  const hits = [];
  for (const surface of surfaces) {
    if (rayBox(origin, direction, surface.bounds) === null) continue;
    let nearest = Infinity;
    for (let i = 0; i < surface.indices.length; i += 3) {
      const t = rayTriangle(origin, direction, corner(surface.positions, surface.indices[i]), corner(surface.positions, surface.indices[i + 1]), corner(surface.positions, surface.indices[i + 2]));
      if (t !== null && t < nearest) nearest = t;
    }
    if (nearest < Infinity) hits.push({ surface, distance: nearest, point: along(origin, direction, nearest) });
  }
  return hits.sort((a, b) => a.distance - b.distance);
}

export function hitsNear(surfaces, point, reach) {
  const hits = [];
  for (const surface of surfaces) {
    const { min, max } = surface.bounds;
    if ([0, 1, 2].some((k) => point[k] < min[k] - reach || point[k] > max[k] + reach)) continue;
    let nearest = Infinity, at = null;
    for (let i = 0; i < surface.indices.length; i += 3) {
      const found = closestOnTriangle(point, corner(surface.positions, surface.indices[i]), corner(surface.positions, surface.indices[i + 1]), corner(surface.positions, surface.indices[i + 2]));
      const gap = Math.hypot(...sub(found, point));
      if (gap < nearest) [nearest, at] = [gap, found];
    }
    if (nearest <= reach) hits.push({ surface, distance: nearest, point: at });
  }
  return hits.sort((a, b) => a.distance - b.distance);
}

export const setOfSlot = (slot, isOn = () => false) => (slot ? setFor(slot, isOn) : null);
