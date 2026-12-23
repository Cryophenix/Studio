import { Mesh, smoothNormals } from './mesh.js';
import { lathe, plate, steps, tube } from './parts.js';
import { IDENTITY, TAU, add, cross, dot, lerp, moved, mul, sub, unit } from './space.js';
import { anglesFrom, hung, travelled, tubeRows, undersideOf } from './unroll.js';

const DENSITY = [1, 0.5, 0.25];

export const bulge = ({ height, belly, ends }) => (y) => { const t = (2 * y) / height - 1; return ends + (belly - ends) * (1 - t * t); };

function stave({ height, belly, ends, count = 18, gap = 0.004, thickness = 0.022, rows = 10, across = 2, material }, q) {
  const mesh = new Mesh(), radius = bulge({ height, belly, ends }), R = steps(rows, q, 3), C = steps(across, q, 1);
  const half = Math.PI / count - gap / (2 * belly), angles = Array.from({ length: C + 1 }, (_, j) => -half + (2 * half * j) / C);
  const ys = Array.from({ length: R + 1 }, (_, k) => (height * k) / R);
  const point = (y, a, inset) => { const r = radius(y) - inset; return [r * Math.cos(a), y, r * Math.sin(a)]; };
  const grainOf = (y, a, inset) => [y, a * belly, inset];
  const surface = (inset) => ys.map((y) => angles.map((a) => point(y, a, inset)));
  const grains = (inset) => ys.map((y) => angles.map((a) => grainOf(y, a, inset)));
  const outer = surface(0), inner = surface(thickness);
  mesh.grid(material, outer, smoothNormals(outer, { outward: ([x, , z]) => [x, 0, z] }), grains(0));
  mesh.grid(material, inner, smoothNormals(inner, { outward: ([x, , z]) => [-x, 0, -z] }), grains(thickness));
  for (const a of [angles[0], angles[C]]) {
    const side = [ys.map((y) => point(y, a, 0)), ys.map((y) => point(y, a, thickness))], n = mul([-Math.sin(a), 0, Math.cos(a)], a > 0 ? 1 : -1);
    mesh.grid(material, side, side.map((row) => row.map(() => n)), [ys.map((y) => grainOf(y, a, 0)), ys.map((y) => grainOf(y, a, thickness))]);
  }
  for (const [y, n] of [[0, [0, -1, 0]], [height, [0, 1, 0]]]) {
    const end = [angles.map((a) => point(y, a, 0)), angles.map((a) => point(y, a, thickness))];
    mesh.grid(material, end, end.map((row) => row.map(() => n)), [angles.map((a) => grainOf(y, a, 0)), angles.map((a) => grainOf(y, a, thickness))]);
  }
  return mesh;
}

function resampled(path, closed, spacing) {
  const points = closed ? [...path, path[0]] : path, out = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const n = Math.max(1, Math.ceil(Math.hypot(...sub(points[i + 1], points[i])) / spacing));
    for (let k = 0; k < n; k++) out.push(lerp(points[i], points[i + 1], k / n));
  }
  if (!closed) out.push(points[points.length - 1]);
  return out;
}

function rope({ path, radius, strands = 3, lay = 0.1, depth = 0.22, sides = 12, spacing = 0.012, closed = false, caps = true, material }, q) {
  const mesh = new Mesh(), line = resampled(path, closed, spacing / DENSITY[q]), count = line.length, n = q === 2 ? steps(sides, q, 6) : sides;
  const grooved = q < 2;
  const tangents = line.map((_, i) => unit(sub(line[closed ? (i + 1) % count : Math.min(count - 1, i + 1)], line[closed ? (i - 1 + count) % count : Math.max(0, i - 1)])));
  let side = unit(cross(tangents[0], Math.abs(tangents[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const frames = tangents.map((t) => { side = unit(sub(side, mul(t, dot(side, t)))); return [side, cross(side, t)]; });
  const lengths = travelled(closed ? [...line, line[0]] : line), middle = count >> 1;
  const rows = closed ? [...line.keys(), 0] : [...line.keys()];
  const around = anglesFrom(undersideOf(frames[middle], tangents[middle]), n);
  const P = rows.map((i, r) => {
    const s = lengths[r], [u, v] = frames[i];
    return around.map((a) => {
      const phase = (strands * (a - (TAU * s) / lay)) / 2, rr = grooved ? radius * (1 - depth * (1 - Math.abs(Math.cos(phase)))) : radius;
      return add(line[i], add(mul(u, rr * Math.cos(a)), mul(v, rr * Math.sin(a))));
    });
  });
  const G = rows.map((_, r) => around.map((a) => [lengths[r], radius * Math.cos(a), radius * Math.sin(a)]));
  mesh.grid(material, P, smoothNormals(P, { closedU: true, outward: (p) => sub(p, line[0]) }).map((row, r) => row.map((nn, j) => {
    const centre = line[rows[r]], out = sub(P[r][j], centre);
    return dot(nn, out) < 0 ? mul(nn, -1) : nn;
  })), G, tubeRows(rows.map(() => radius), lengths, around));
  if (!closed && caps) {
    for (const [i, sign] of [[0, -1], [count - 1, 1]]) {
      const ring = P[i].slice(0, n), triangles = Array.from({ length: n - 2 }, (_, k) => [0, k + 1, k + 2]);
      mesh.polygon(material, ring, mul(tangents[i], sign), triangles, G[i].slice(0, n));
    }
  }
  return mesh;
}

function canopy({ size: [w, d], rise, sag = 1.3, rows = 10, across = 12, thickness = 0.01, piping = null, material }, q) {
  const mesh = new Mesh(), R = steps(rows, q, 2), C = steps(across, q, 2), corners = [[w / 2, d / 2], [-w / 2, d / 2], [-w / 2, -d / 2], [w / 2, -d / 2]];
  const over = (x, z, t) => [x * (1 - t), rise * t ** sag, z * (1 - t)];
  corners.forEach((p, k) => {
    const r = corners[(k + 1) % 4], out = unit([p[0] + r[0], 0, p[1] + r[1]]);
    const surface = (drop) => Array.from({ length: R + 1 }, (_, i) => Array.from({ length: C + 1 }, (_, j) => sub(over(p[0] + ((r[0] - p[0]) * j) / C, p[1] + ((r[1] - p[1]) * j) / C, i / R), [0, drop, 0])));
    const top = surface(0), under = surface(thickness), rim = [top[0], under[0]];
    mesh.grid(material, top, smoothNormals(top, { outward: () => [0, 1, 0] }), top, hung(top, -1, -1));
    mesh.grid(material, under, smoothNormals(under, { outward: () => [0, -1, 0] }), under, hung(under, 1, -1));
    mesh.grid(material, rim, rim.map((row) => row.map(() => out)));
  });
  if (piping) {
    const H = steps(rows * 2, q, 3), cord = (path, closed = false) => mesh.place(tube({ path, radius: piping.radius, closed, smooth: 0, sides: 6, material: piping.material }, q), IDENTITY);
    for (const [x, z] of corners) cord(Array.from({ length: H + 1 }, (_, i) => over(x, z, i / H)));
    cord(corners.map(([x, z]) => [x, 0, z]), true);
  }
  return mesh;
}

function valance({ length, height, drop, count, thickness = 0.006, per = 8, cord = null, tassel = null, material }, q) {
  const mesh = new Mesh(), n = steps(per, q, 3), span = length / count, joint = drop - height, edge = [];
  for (let i = 0; i < count; i++) for (let k = 0; k < n; k++) edge.push([-length / 2 + span * (i + k / n), joint - drop * Math.sin((Math.PI * k) / n)]);
  edge.push([length / 2, joint]);
  mesh.place(plate({ outline: [[-length / 2, 0], ...edge, [length / 2, 0]], thickness, back: true, material }, q), moved([0, 0, -thickness / 2]));
  if (cord) mesh.place(tube({ path: edge.map(([x, y]) => [x, y, 0]), radius: cord.radius, smooth: 0, sides: 5, material: cord.material }, q), IDENTITY);
  if (tassel) {
    const { length: l, radius: r, material: m } = tassel, profile = [[0, -l], [r, -l], [r * 1.1, -l + r * 0.6], [r * 0.6, -l * 0.45], [r * 0.4, -l * 0.25], [r * 0.5, 0], [0, 0]];
    for (let i = 1; i < count; i++) mesh.place(lathe({ profile, sides: 6, material: m }, q), moved([-length / 2 + span * i, joint - (cord?.radius ?? 0), 0]));
  }
  return mesh;
}

export const GOODS = { stave, rope, canopy, valance };
