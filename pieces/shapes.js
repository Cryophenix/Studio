import { TILE } from './surface.js';

const TAU = Math.PI * 2;

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function sheet(surface, rows, closed) {
  const first = surface.positions.length / 3, n = rows[0].length, last = rows.length - 1;
  const normals = rows.map((row, i) => row.map(({ p }, j) => {
    const before = closed ? row[(j - 1 + n) % n] : row[Math.max(0, j - 1)], after = closed ? row[(j + 1) % n] : row[Math.min(n - 1, j + 1)];
    const across = minus(after.p, before.p), up = minus(rows[Math.min(last, i + 1)][j].p, rows[Math.max(0, i - 1)][j].p);
    // up x across points out of a sheet whose rows climb while its columns turn from +x toward +z
    const normal = [up[1] * across[2] - up[2] * across[1], up[2] * across[0] - up[0] * across[2], up[0] * across[1] - up[1] * across[0]], length = Math.hypot(...normal);
    return length > 1e-12 ? normal.map((v) => v / length) : null;
  }));
  const borrowed = (i, j) => {
    for (let k = 1; k <= last; k++) for (const at of [i - k, i + k]) if (normals[at]?.[j]) return normals[at][j];
    return [0, 1, 0];
  };
  rows.forEach((row, i) => row.forEach(({ p, uv, lit = 1 }, j) => {
    surface.positions.push(...p);
    surface.normals.push(...(normals[i][j] ?? borrowed(i, j)));
    surface.uvs.push(uv[0] / TILE, uv[1] / TILE);
    surface.colours.push(lit, lit, lit);
  }));
  for (let i = 0; i < last; i++) {
    for (let j = 0; j + 1 < n; j++) {
      const a = first + i * n + j, b = a + n;
      surface.indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
}

const runOf = (profile) => {
  let along = 0;
  return profile.map(([r, h], i) => (along += i ? Math.hypot(r - profile[i - 1][0], h - profile[i - 1][1]) : 0));
};

export function turned(surface, profile, around, lit = () => 1) {
  const lengths = runOf(profile);
  sheet(surface, profile.map(([r, h], i) => Array.from({ length: around + 1 }, (_, j) => {
    const a = Math.PI + (TAU * j) / around;
    return { p: [r * Math.cos(a), h, r * Math.sin(a)], uv: [(TAU * profile[0][0] * j) / around, lengths[i]], lit: lit(i / (profile.length - 1)) };
  })), false);
}

function swept(surface, profile, pieces, lit = () => 1) {
  const lengths = runOf(profile);
  for (const piece of pieces) {
    let run = 0;
    const runs = piece.map(({ p }, j) => (run += j ? Math.hypot(p[0] - piece[j - 1].p[0], p[1] - piece[j - 1].p[1]) : 0));
    sheet(surface, profile.map(([o, h], i) => piece.map(({ p, n }, j) => ({ p: [p[0] + n[0] * o, h, p[1] + n[1] * o], uv: [runs[j], lengths[i]], lit: lit(i / (profile.length - 1)) }))), false);
  }
}

export function sweptProfile(surface, segments, pieces) {
  for (const { points, lit } of segments) swept(surface, points, pieces, lit);
}

export function turnedProfile(surface, segments, around) {
  for (const { points, lit } of segments) turned(surface, points, around, lit);
}

function quad(surface, corners, normal, lit = 1) {
  const first = surface.positions.length / 3, [a, b, , d] = corners, u = Math.hypot(...minus(b, a)), v = Math.hypot(...minus(d, a));
  corners.forEach((p, i) => {
    surface.positions.push(...p);
    surface.normals.push(...normal);
    surface.uvs.push((i === 1 || i === 2 ? u : 0) / TILE, (i >= 2 ? v : 0) / TILE);
    surface.colours.push(lit, lit, lit);
  });
  const e1 = minus(b, a), e2 = minus(corners[2], a), face = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const facing = face[0] * normal[0] + face[1] * normal[1] + face[2] * normal[2] > 0;
  surface.indices.push(...(facing ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => first + i));
}

export function box(surface, [x0, y0, z0], [x1, y1, z1], faces = ['+x', '-x', '+y', '-y', '+z', '-z']) {
  const sides = {
    '+z': [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]],
    '-z': [[[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1]],
    '+x': [[[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0]],
    '-x': [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
    '+y': [[[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0]],
    '-y': [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]],
  };
  for (const face of faces) quad(surface, ...sides[face]);
}

export const roll = (centre, foot, tube, steps, from = -Math.PI / 2, to = Math.PI / 2) => Array.from({ length: steps + 1 }, (_, s) => {
  const a = from + ((to - from) * s) / steps;
  return [centre + tube * Math.cos(a), foot + tube + tube * Math.sin(a)];
});

export const ovolo = (inner, foot, out, rise, steps) => Array.from({ length: steps + 1 }, (_, s) => {
  const a = (Math.PI / 2) * (s / steps);
  return [inner + out * Math.sin(a), foot + rise * (1 - Math.cos(a))];
});

export const rectangle = (hx, hz) => [
  [{ p: [hx, -hz], n: [1, -1] }, { p: [hx, hz], n: [1, 1] }],
  [{ p: [hx, hz], n: [1, 1] }, { p: [-hx, hz], n: [-1, 1] }],
  [{ p: [-hx, hz], n: [-1, 1] }, { p: [-hx, -hz], n: [-1, -1] }],
  [{ p: [-hx, -hz], n: [-1, -1] }, { p: [hx, -hz], n: [1, -1] }],
];
