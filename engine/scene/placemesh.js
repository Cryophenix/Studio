import { BackSide, BufferAttribute, DoubleSide, Mesh, MeshStandardMaterial } from 'three';
import { waterMaterial } from './water.js';
import { glaze } from './glass.js';
import { roomsBehind } from './panes.js';
import { describeSurface } from './surfacechain.js';
import { drain } from '../shared/slices.js';

const LOOKS = {
  ground: { roughness: 0.5, cast: false, offset: true },
  floor: { roughness: 0.5, cast: false, offset: true },
  solid: { roughness: 0.62, cast: true, rounded: true },
  glass: { roughness: 0.12, cast: true, rounded: true, glass: true, bothSides: true },
  clear: { roughness: 0.12, cast: false, rounded: true, glass: true, clear: true },
  windows: { roughness: 0.12, cast: false, rounded: true, glass: true, clear: true, street: true },
  panes: { cast: false, rounded: true, rooms: true },
  water: { cast: false, rounded: true, wet: true, water: true },
  crowd: { roughness: 0.7, cast: true },
  standIn: { hidden: true },
  standInWater: { hidden: true, wet: true },
};
const CREASE = Math.cos((35 * Math.PI) / 180);
const POINTS_A_STEP = 0xffff;

function upright(count) {
  const normals = new Int8Array(count * 3);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 127;
  return new BufferAttribute(normals, 3, true);
}

function faceNormals(P, I) {
  const normals = new Float32Array(I.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    normals[t] = uy * vz - uz * vy;
    normals[t + 1] = uz * vx - ux * vz;
    normals[t + 2] = ux * vy - uy * vx;
  }
  return normals;
}

function* cornersAtEachPoint(P, I) {
  const bits = new Uint32Array(Float32Array.from(P).buffer), count = P.length / 3, pointOf = new Int32Array(count);
  const mask = (1 << Math.ceil(Math.log2(count * 2 + 2))) - 1, slots = new Int32Array(mask + 1).fill(-1);
  let points = 0;
  for (let v = 0; v < count; v++) {
    if (!(v & POINTS_A_STEP)) yield;
    const a = bits[v * 3], b = bits[v * 3 + 1], c = bits[v * 3 + 2];
    let slot = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & mask;
    while (slots[slot] >= 0 && (bits[slots[slot] * 3] !== a || bits[slots[slot] * 3 + 1] !== b || bits[slots[slot] * 3 + 2] !== c)) slot = (slot + 1) & mask;
    if (slots[slot] < 0) {
      slots[slot] = v;
      pointOf[v] = points++;
    } else pointOf[v] = pointOf[slots[slot]];
  }
  yield;
  const start = new Int32Array(points + 1);
  for (let k = 0; k < I.length; k++) start[pointOf[I[k]] + 1]++;
  for (let p = 0; p < points; p++) start[p + 1] += start[p];
  const corners = new Int32Array(I.length), fill = start.slice(0, points);
  for (let k = 0; k < I.length; k++) corners[fill[pointOf[I[k]]]++] = k;
  return { start, corners };
}

function* smoothGroups(P, I) {
  const area = faceNormals(P, I);
  yield;
  const { start, corners } = yield* cornersAtEachPoint(P, I);
  yield;
  const groupOf = new Int32Array(I.length), sums = [];
  const seeds = [];
  for (let p = 0; p + 1 < start.length; p++) {
    if (!(p & POINTS_A_STEP)) yield;
    seeds.length = 0;
    for (let s = start[p]; s < start[p + 1]; s++) {
      const k = corners[s], t = k - (k % 3), l = Math.hypot(area[t], area[t + 1], area[t + 2]) || 1;
      const ux = area[t] / l, uy = area[t + 1] / l, uz = area[t + 2] / l;
      let group = -1;
      for (let i = 0; i < seeds.length && group < 0; i += 4) if (seeds[i] * ux + seeds[i + 1] * uy + seeds[i + 2] * uz >= CREASE) group = seeds[i + 3];
      if (group < 0) {
        group = sums.length / 3;
        seeds.push(ux, uy, uz, group);
        sums.push(0, 0, 0);
      }
      sums[group * 3] += area[t]; sums[group * 3 + 1] += area[t + 1]; sums[group * 3 + 2] += area[t + 2];
      groupOf[k] = group;
    }
  }
  return { groupOf, sums };
}

function* creased(geometry) {
  const I = geometry.index.array, { groupOf, sums } = yield* smoothGroups(geometry.attributes.position.array, I);
  const source = [], groupOfCopy = [], next = [], copyOf = new Int32Array(geometry.attributes.position.count).fill(-1), index = new Uint32Array(I.length);
  for (let k = 0; k < I.length; k++) {
    if (!(k & POINTS_A_STEP)) yield;
    const v = I[k], group = groupOf[k];
    let copy = copyOf[v];
    while (copy >= 0 && groupOfCopy[copy] !== group) copy = next[copy];
    if (copy < 0) {
      copy = source.length;
      source.push(v);
      groupOfCopy.push(group);
      next.push(copyOf[v]);
      copyOf[v] = copy;
    }
    index[k] = copy;
  }
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const size = attribute.itemSize, from = attribute.array, to = new from.constructor(source.length * size);
    for (let i = 0; i < source.length; i++) for (let a = 0; a < size; a++) to[i * size + a] = from[source[i] * size + a];
    yield;
    geometry.setAttribute(name, new BufferAttribute(to, size, attribute.normalized));
  }
  const normals = new Int8Array(source.length * 3);
  groupOfCopy.forEach((group, i) => {
    const x = sums[group * 3], y = sums[group * 3 + 1], z = sums[group * 3 + 2], l = Math.hypot(x, y, z) || 1;
    normals[i * 3] = Math.round((x / l) * 127); normals[i * 3 + 1] = Math.round((y / l) * 127); normals[i * 3 + 2] = Math.round((z / l) * 127);
  });
  geometry.setAttribute('normal', new BufferAttribute(normals, 3, true));
  geometry.setIndex(new BufferAttribute(index, 1));
}

function withLook(material, look, geometry, whole = false) {
  if (look.rooms) roomsBehind(material);
  if (look.clear) Object.assign(material, { transparent: true, depthWrite: false, side: DoubleSide });
  if (look.bothSides) Object.assign(material, { side: DoubleSide, shadowSide: BackSide });
  if (look.glass) glaze(material, { clear: look.clear, street: look.street, roofed: Boolean(geometry.attributes.roofed), edged: Boolean(geometry.attributes.paneEdge), whole });
  if (look.offset) Object.assign(material, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return material;
}

export const PLACE_LOOKS = Object.keys(LOOKS).filter((kind) => !LOOKS[kind].hidden);

export function lookMaterial(kind, material, geometry) {
  const look = LOOKS[kind];
  const made = look.water ? describeSurface(waterMaterial({ foam: true, clear: true }), { layer: kind }) : material;
  if (look.roughness !== undefined && !look.water) made.roughness = look.roughness;
  return { material: withLook(made, look, geometry, true), cast: Boolean(look.cast) };
}

const effectLook =({ roughness, metalness, cast = true, offset = false }) => ({ roughness, metalness, cast, offset, rounded: true, shaped: true });

export function* placing(layers, surfaces = null, place = {}) {
  const meshes = [];
  for (const { kind, geometry, materials, effect } of layers) {
    const look = effect ? effectLook(effect) : LOOKS[kind] || LOOKS.solid;
    if (look.rounded && !look.shaped) yield* creased(geometry);
    else if (!look.rounded) geometry.setAttribute('normal', upright(geometry.attributes.position.count));
    const material = look.water ? waterMaterial({ foam: true, clear: true }) : new MeshStandardMaterial({ vertexColors: true, flatShading: !look.rounded, ...(look.roughness !== undefined && { roughness: look.roughness }), metalness: look.metalness ?? 0, visible: !look.hidden });
    describeSurface(material, { place, layer: effect ? `${kind}:${effect.material}` : kind, ...(geometry.attributes.slabSeed && { slabSeed: true }), ...(geometry.attributes.paneSize && { paneSize: true }), ...(geometry.attributes.paneEdge && { paneEdge: true }), ...(geometry.attributes.paneTilt && { paneTilt: true }), ...(geometry.attributes.indoors && { indoors: true }) });
    if (surfaces && !look.hidden && !look.water && !look.rooms) yield* surfaces.dressing(material, geometry, materials);
    withLook(material, look, geometry);
    geometry.computeBoundingSphere();
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = Boolean(look.cast);
    mesh.receiveShadow = true;
    meshes.push(mesh);
    yield;
  }
  return meshes;
}

export const placeMeshes = (layers, surfaces = null, place = {}) => drain(placing(layers, surfaces, place));

