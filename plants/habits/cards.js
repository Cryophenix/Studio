import { Vector3 } from 'three';
import { lerp } from '../grow.js';

const TAU = Math.PI * 2;
const INSET = 0.12;
export const UP = new Vector3(0, 1, 0);

export const between = (random, [a, b]) => lerp(a, b, random());
export const pick = (random, list) => list[Math.floor(random() * list.length)];
export const tinted = (colour, shade) => colour.map((c) => Math.min(1, c * shade));

export function strip(leaves, from, along, across, length, width, tile, colour, normal) {
  const [u0, v0, u1, v1] = tile, base = leaves.count, top = new Vector3().copy(from).addScaledVector(along, length);
  for (const [p, u, v] of [[from, u0, v1], [from, u1, v1], [top, u1, v0], [top, u0, v0]]) {
    leaves.vertex(new Vector3().copy(p).addScaledVector(across, (u === u0 ? -0.5 : 0.5) * width), normal, u, v, colour);
  }
  leaves.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

export function ribbon(leaves, points, across, width, tile, colours, normals) {
  const [u0, v0, u1, v1] = tile, base = leaves.count, last = points.length - 1;
  points.forEach((p, i) => {
    const v = lerp(v1, v0, i / last), side = Array.isArray(across) ? across[i] : across;
    leaves.vertex(new Vector3().copy(p).addScaledVector(side, -0.5 * width), normals[i], u0, v, colours[i]);
    leaves.vertex(new Vector3().copy(p).addScaledVector(side, 0.5 * width), normals[i], u1, v, colours[i]);
  });
  for (let i = 0; i < last; i++) {
    const a = base + i * 2;
    leaves.indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
}

export function cup(surface, at, axis, scale, rings, tile, tint, random) {
  const side = sideOf(axis), other = new Vector3().crossVectors(axis, side).normalize(), turnBy = random() * TAU;
  rings.forEach(({ petals, rise, length, wide = 0.5, fold = 0, curl = 0, spread = 0.008 }, ring) => {
    for (let k = 0; k < petals; k++) {
      const a = turnBy + ((k + ring * 0.5) / petals) * TAU + (random() - 0.5) * 0.15;
      const out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(other, Math.sin(a));
      const along = out.clone().multiplyScalar(Math.cos(rise)).addScaledVector(axis, Math.sin(rise)).normalize(), across = new Vector3().crossVectors(axis, out).normalize();
      const size = length * scale * lerp(0.9, 1.08, random()), colour = tinted(tint, lerp(0.86, 1, ring / rings.length)), from = at.clone().addScaledVector(out, spread * scale);
      if (curl) bentPetal(surface, from, out, axis, across, rise, curl * lerp(0.85, 1.15, random()), size, size * wide, tile, colour, fold);
      else if (fold) facetedPetal(surface, from, along, across, size, size * wide, tile, colour, axis, fold);
      else strip(surface, from, along, across, size, size * wide, tile, colour, along.clone().add(axis).normalize());
    }
  });
}

function facetedPetal(surface, from, along, across, length, width, [u0, v0, u1, v1], colour, axis, fold) {
  const face = new Vector3().crossVectors(along, across).normalize();
  if (face.dot(axis) < 0) face.negate();
  const top = from.clone().addScaledVector(along, length), um = (u0 + u1) / 2;
  for (const side of [-1, 1]) {
    const edge = across.clone().multiplyScalar(side * 0.5 * width).addScaledVector(face, fold * 0.5 * width), base = surface.count;
    const lit = face.clone().addScaledVector(across, -side * fold).add(along.clone().multiplyScalar(0.3)).normalize(), u = side < 0 ? u0 : u1;
    for (const [p, uu, v] of [[from, um, v1], [from.clone().add(edge), u, v1], [top.clone().add(edge), u, v0], [top, um, v0]]) surface.vertex(p, lit, uu, v, colour);
    surface.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

const BENDS = 4;

function bentPetal(surface, from, out, axis, across, rise, curl, length, width, [u0, v0, u1, v1], colour, fold) {
  const points = [from.clone()], faces = [], step = length / BENDS, um = (u0 + u1) / 2;
  for (let i = 0; i <= BENDS; i++) {
    const angle = rise - curl * ((i + 0.5) / BENDS) ** 1.4, along = out.clone().multiplyScalar(Math.cos(angle)).addScaledVector(axis, Math.sin(angle)).normalize();
    const face = new Vector3().crossVectors(along, across).normalize();
    if (face.dot(axis) * Math.cos(angle) - face.dot(out) * Math.sin(angle) < 0) face.negate();
    faces.push({ along, face });
    if (i < BENDS) points.push(points[i].clone().addScaledVector(along, step));
  }
  for (const side of [-1, 1]) {
    const base = surface.count, u = side < 0 ? u0 : u1;
    points.forEach((p, i) => {
      const { along, face } = faces[Math.min(i, BENDS)], taper = 1 - 0.15 * (i / BENDS) ** 2;
      const edge = across.clone().multiplyScalar(side * 0.5 * width * taper).addScaledVector(face, fold * 0.5 * width * taper);
      const lit = face.clone().addScaledVector(across, -side * fold).addScaledVector(along, 0.3).normalize(), v = lerp(v1, v0, i / BENDS);
      surface.vertex(p, lit, um, v, colour);
      surface.vertex(p.clone().add(edge), lit, u, v, colour);
    });
    for (let i = 0; i < BENDS; i++) {
      const a = base + i * 2;
      surface.indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
}

export function inner([u0, v0, u1, v1]) {
  const mu = (u1 - u0) * INSET, mv = (v1 - v0) * INSET;
  return [u0 + mu, v0 + mv, u1 - mu, v1 - mv];
}

export function shell(leaves, at, tile, colour, rings = 20, segments = 32) {
  const [u0, v0, u1, v1] = inner(tile), base = leaves.count;
  for (let i = 0; i <= rings; i++) {
    const polar = (i / rings) * Math.PI;
    for (let j = 0; j <= segments; j++) {
      const azimuth = (j / segments) * TAU, dir = new Vector3(Math.sin(polar) * Math.cos(azimuth), Math.cos(polar), Math.sin(polar) * Math.sin(azimuth));
      const { p, normal, shade } = at(dir);
      leaves.vertex(p, normal, lerp(u0, u1, j / segments), lerp(v0, v1, i / rings), tinted(colour, shade));
    }
  }
  grid(leaves, base, rings, segments);
}

export function revolve(leaves, rings, tile, colour, segments = 32) {
  const [u0, v0, u1, v1] = inner(tile), base = leaves.count;
  rings.forEach(({ y, r, shade = 1 }, i) => {
    const before = rings[Math.max(0, i - 1)], after = rings[Math.min(rings.length - 1, i + 1)];
    const rise = after.y - before.y, spread = after.r - before.r, slope = Math.hypot(rise, spread) || 1;
    for (let j = 0; j <= segments; j++) {
      const azimuth = (j / segments) * TAU, c = Math.cos(azimuth), s = Math.sin(azimuth);
      leaves.vertex(new Vector3(c * r, y, s * r), new Vector3((c * rise) / slope, -spread / slope, (s * rise) / slope).normalize(),
        lerp(u0, u1, j / segments), lerp(v0, v1, i / (rings.length - 1)), tinted(colour, shade));
    }
  });
  grid(leaves, base, rings.length - 1, segments);
}

export function grid(leaves, base, rows, segments) {
  const row = segments + 1;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < segments; j++) {
      const a = base + i * row + j, b = a + row;
      leaves.indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
}

const FACES = [
  [new Vector3(1, 0, 0), 0.85], [new Vector3(-1, 0, 0), 0.85], [new Vector3(0, 1, 0), 1], [new Vector3(0, -1, 0), 0.5], [new Vector3(0, 0, 1), 0.85], [new Vector3(0, 0, -1), 0.85],
];

export function block(leaves, min, max, tile, colour) {
  const [u0, v0, u1, v1] = inner(tile), centre = new Vector3().addVectors(min, max).multiplyScalar(0.5), half = new Vector3().subVectors(max, min).multiplyScalar(0.5);
  for (const [n, shade] of FACES) {
    const a = new Vector3(n.y, n.z, n.x), b = new Vector3().crossVectors(n, a), base = leaves.count;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = new Vector3().copy(n).addScaledVector(a, x).addScaledVector(b, y).multiply(half).add(centre);
      leaves.vertex(p, n, x < 0 ? u0 : u1, y < 0 ? v1 : v0, tinted(colour, shade));
    }
    leaves.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

export function sideOf(dir) {
  const side = new Vector3(-dir.z, 0, dir.x);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  return side.normalize();
}
