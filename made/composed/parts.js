import { Mesh, smoothNormals } from './mesh.js';
import { IDENTITY, TAU, add, cross, dot, lerp, moved, mul, seeded, signedArea, sub, sub2, triangulate, turned, unit, unit2 } from './space.js';
import { GOODS } from './goods.js';
import { painted } from './painted.js';
import { anglesFrom, anglesFromBack, hung, travelled, tubeRows, turnedZones, undersideOf } from './unroll.js';

const SHARP = Math.cos(35 * (Math.PI / 180));
const DETAIL = [1, 0.6, 0.35];
const AXES = { x: 0, y: 1, z: 2 };

export const steps = (n, q, least = 3) => Math.max(least, Math.round(n * DETAIL[q]));

const grainAlong = (axis) => {
  const a = AXES[axis], [b, c] = [0, 1, 2].filter((k) => k !== a);
  return (p) => [p[a], p[b], p[c]];
};

const longest = (size) => ['x', 'y', 'z'][size.indexOf(Math.max(...size))];

function cells(mesh, material, [a, b, c, d], n, g, cell) {
  const across = Math.max(1, Math.ceil(Math.hypot(...sub(b, a)) / cell)), up = Math.max(1, Math.ceil(Math.hypot(...sub(d, a)) / cell));
  if (across * up === 1) return mesh.quad(material, [a, b, c, d], n, [a, b, c, d].map(g));
  const P = Array.from({ length: up + 1 }, (_, i) => Array.from({ length: across + 1 }, (_, j) => lerp(lerp(a, b, j / across), lerp(d, c, j / across), i / up)));
  mesh.grid(material, P, P.map((row) => row.map(() => n)), P.map((row) => row.map(g)));
}

export function block({ from, to, bevel = 0, grain, hide = [], cell = 0, taper = 1, material }, q = 0) {
  const mesh = new Mesh(), lo = from.map((v, k) => Math.min(v, to[k])), hi = from.map((v, k) => Math.max(v, to[k]));
  const size = hi.map((v, k) => v - lo[k]), centre = lo.map((v, k) => (v + hi[k]) / 2), half = size.map((s) => s / 2);
  const e = q === 2 ? 0 : Math.min(bevel, ...half.map((h) => h * 0.45)), along = grainAlong(grain ?? longest(size));
  const point = (signs, inset) => centre.map((c, k) => c + signs[k] * (half[k] - inset[k]) * (k !== 1 && signs[1] < 0 ? taper : 1));
  const g = (p) => along(sub(p, centre));
  for (let a = 0; a < 3; a++) {
    for (const s of [-1, 1]) {
      if (hide.includes(`${s > 0 ? '+' : '-'}${'xyz'[a]}`)) continue;
      const [b, c] = [0, 1, 2].filter((k) => k !== a), n = [0, 0, 0];
      n[a] = s;
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sb, sc]) => {
        const signs = [0, 0, 0], inset = [0, 0, 0];
        signs[a] = s; signs[b] = sb; signs[c] = sc; inset[b] = e; inset[c] = e;
        return point(signs, inset);
      });
      if (cell > 0 && q < 2) cells(mesh, material, corners, n, g, cell / DETAIL[q]);
      else mesh.quad(material, corners, n, corners.map(g));
    }
  }
  if (e <= 0) return mesh;
  for (let c = 0; c < 3; c++) {
    const [a, b] = [0, 1, 2].filter((k) => k !== c);
    for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
      const n = [0, 0, 0];
      n[a] = sa; n[b] = sb;
      const corners = [-1, 1].flatMap((sc) => {
        const one = [0, 0, 0], two = [0, 0, 0], inset1 = [0, 0, 0], inset2 = [0, 0, 0];
        one[a] = sa; one[b] = sb; one[c] = sc; two[a] = sa; two[b] = sb; two[c] = sc;
        inset1[b] = e; inset1[c] = e; inset2[a] = e; inset2[c] = e;
        return sc < 0 ? [point(one, inset1), point(two, inset2)] : [point(two, inset2), point(one, inset1)];
      });
      mesh.quad(material, corners, unit(n), corners.map(g));
    }
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const signs = [sx, sy, sz], corners = [0, 1, 2].map((a) => point(signs, [0, 1, 2].map((k) => (k === a ? 0 : e))));
    mesh.polygon(material, corners, unit(signs), [[0, 1, 2]], corners.map(g));
  }
  return mesh;
}

function profileRows(profile) {
  const segments = profile.slice(1).map((p, i) => { const d = unit2(sub2(p, profile[i])); return [d[1], -d[0]]; });
  const rows = [];
  profile.forEach((p, i) => {
    const before = segments[i - 1], after = segments[i];
    if (!before || !after) return rows.push({ p, n: before ?? after, cut: false });
    if (before[0] * after[0] + before[1] * after[1] >= SHARP) return rows.push({ p, n: unit2([before[0] + after[0], before[1] + after[1]]), cut: false });
    rows.push({ p, n: before, cut: true }, { p, n: after, cut: false });
  });
  return rows;
}

function rowRuns(rows) {
  const runs = [[]];
  for (const row of rows) {
    runs[runs.length - 1].push(row);
    if (row.cut) runs.push([]);
  }
  return runs.filter((run) => run.length > 1);
}

export function lathe({ profile, sides = 16, material, turn = 0 }, q) {
  const mesh = new Mesh(), around = anglesFromBack(steps(sides, q, 4), turn);
  for (const { rows, unrolled } of turnedZones(rowRuns(profileRows(profile)))) {
    const P = rows.map(({ p: [r, y] }) => around.map((a) => [r * Math.cos(a), y, r * Math.sin(a)]));
    const N = rows.map(({ n: [nr, ny] }) => around.map((a) => [nr * Math.cos(a), ny, nr * Math.sin(a)]));
    mesh.grid(material, P, N, P.map((row) => row.map(([x, y, z]) => [y, x, z])), unrolled(around));
  }
  return mesh;
}

function fluted({ from, to, radius, top = radius, count = 16, depth = 0.008, share = 0.72, fade = 0.04, material }, q) {
  const mesh = new Mesh(), per = q === 0 ? 6 : q === 1 ? 4 : 0, around = anglesFromBack(per ? count * per : steps(24, q, 8), 0);
  const heights = per ? [from, from + fade, to - fade, to] : [from, to], depthAt = per ? [0, 1, 1, 0] : [0, 0];
  const cut = (a) => {
    const u = ((((a / TAU) * count) % 1) + 1) % 1, d = Math.abs(u - 0.5) / (share / 2);
    return d < 1 ? Math.sqrt(1 - d * d) : 0;
  };
  const radii = heights.map((y) => radius + ((top - radius) * (y - from)) / (to - from));
  const P = heights.map((y, i) => around.map((a) => { const rr = radii[i] - depth * depthAt[i] * cut(a); return [rr * Math.cos(a), y, rr * Math.sin(a)]; }));
  const N = smoothNormals(P, { closedU: true, outward: ([x, , z]) => [x, 0, z] });
  mesh.grid(material, P, N, P.map((row) => row.map(([x, y, z]) => [y, x, z])), tubeRows(radii, heights, around));
  return mesh;
}

export function sweep({ path, profile, closed = false, caps = true, material }) {
  const mesh = new Mesh(), count = path.length, segments = closed ? count : count - 1, inside = signedArea(path) > 0 ? 1 : -1;
  const outOf = (a, b) => { const d = unit2(sub2(b, a)); return [d[1] * inside, -d[0] * inside]; };
  const outs = Array.from({ length: segments }, (_, k) => outOf(path[k], path[(k + 1) % count]));
  const mitre = (k) => {
    const before = outs[(k - 1 + segments) % segments], after = outs[k % segments];
    if (!closed && k === 0) return { m: outs[0], n: outs[0], smooth: true };
    if (!closed && k === count - 1) return { m: outs[segments - 1], n: outs[segments - 1], smooth: true };
    const c = before[0] * after[0] + before[1] * after[1], m = [(before[0] + after[0]) / (1 + c), (before[1] + after[1]) / (1 + c)];
    return { m, n: unit2([before[0] + after[0], before[1] + after[1]]), smooth: c >= SHARP };
  };
  const joints = Array.from({ length: count }, (_, k) => mitre(k));
  const runs = rowRuns(profileRows(profile)), lengths = travelled(closed ? [...path, path[0]] : path);
  const girth = travelled(runs.flat().map(({ p }) => p)), firsts = runs.map((_, i) => runs.slice(0, i).reduce((sum, run) => sum + run.length, 0));
  for (let k = 0; k < segments; k++) {
    const way = unit2(sub2(path[(k + 1) % count], path[k]));
    const ends = [k, (k + 1) % count].map((j, e) => {
      const { m, n, smooth } = joints[j];
      return { at: path[j], m, n: smooth ? n : outs[k], along: lengths[k + e], lean: smooth ? 0 : m[0] * way[0] + m[1] * way[1] };
    });
    for (const [r, run] of runs.entries()) {
      const P = run.map(({ p: [u, v] }) => ends.map(({ at, m }) => [at[0] + m[0] * u, v, at[1] + m[1] * u]));
      const N = run.map(({ n: [nu, nv] }) => ends.map(({ n }) => unit([n[0] * nu, nv, n[1] * nu])));
      const G = run.map(({ p: [u, v] }) => ends.map(({ along }) => [along, u, v]));
      const UV = run.map(({ p: [u] }, i) => ends.map(({ along, lean }) => [along + lean * u, girth[firsts[r] + i]]));
      mesh.grid(material, P, N, G, UV);
    }
  }
  if (!closed && caps) {
    const shape = profile[0][0] === profile[profile.length - 1][0] && profile[0][1] === profile[profile.length - 1][1] ? profile.slice(0, -1) : profile;
    const triangles = triangulate(shape);
    [[0, 1], [count - 1, -1]].forEach(([j, sign]) => {
      const { m } = joints[j], d = unit2(sub2(path[Math.min(count - 1, j + 1)], path[Math.max(0, j - 1)]));
      const points = shape.map(([u, v]) => [path[j][0] + m[0] * u, v, path[j][1] + m[1] * u]);
      mesh.polygon(material, points, [-d[0] * sign, 0, -d[1] * sign], triangles, shape.map(([u, v]) => [lengths[j === 0 ? 0 : segments], u, v]));
    });
  }
  return mesh;
}

function spline(points, closed, per) {
  if (!per || points.length < 3) return points;
  const n = points.length, get = (i) => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]), out = [];
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const [p0, p1, p2, p3] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      out.push(p1.map((_, k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

function interpolated(values, t) {
  if (!Array.isArray(values)) return values;
  const x = t * (values.length - 1), i = Math.min(values.length - 2, Math.floor(x));
  return values[i] + (values[i + 1] - values[i]) * (x - i);
}

export function tube({ path, radius, closed = false, caps = true, sides = 10, smooth = 6, up = null, squash = 1, material }, q) {
  const mesh = new Mesh(), line = spline(path, closed, smooth ? steps(smooth, q, 1) : 0), n = steps(sides, q, 3), count = line.length;
  const tangents = line.map((_, i) => unit(sub(line[closed ? (i + 1) % count : Math.min(count - 1, i + 1)], line[closed ? (i - 1 + count) % count : Math.max(0, i - 1)])));
  let side = up ? unit(cross(tangents[0], up)) : unit(cross(tangents[0], Math.abs(tangents[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const frames = tangents.map((t) => {
    side = up ? unit(cross(t, up)) : unit(sub(side, mul(t, dot(side, t))));
    return [side, cross(side, t)];
  });
  const lengths = travelled(closed ? [...line, line[0]] : line), middle = count >> 1;
  const rows = closed ? [...line.keys(), 0] : [...line.keys()];
  const around = anglesFrom(undersideOf(frames[middle], tangents[middle]), n), radii = rows.map((i) => interpolated(radius, lengths[i] / (lengths[count - 1] || 1)));
  const P = [], N = [], G = [];
  rows.forEach((i, r) => {
    const rr = radii[r], [s, u] = frames[i];
    P.push(around.map((a) => add(line[i], add(mul(s, rr * Math.cos(a)), mul(u, rr * squash * Math.sin(a))))));
    N.push(around.map((a) => unit(add(mul(s, Math.cos(a) * squash), mul(u, Math.sin(a))))));
    G.push(around.map((a) => [lengths[r], rr * Math.cos(a), rr * squash * Math.sin(a)]));
  });
  mesh.grid(material, P, N, G, tubeRows(radii, lengths, around, squash));
  if (!closed && caps) {
    for (const [i, sign] of [[0, -1], [count - 1, 1]]) {
      const row = P[i].slice(0, n), triangles = Array.from({ length: n - 2 }, (_, k) => [0, k + 1, k + 2]);
      mesh.polygon(material, row, mul(tangents[i], sign), triangles, G[i].slice(0, n));
    }
  }
  return mesh;
}

export const ellipse = (rx, rz, n, from = 0) => Array.from({ length: n }, (_, k) => { const a = from + (k / n) * TAU; return [rx * Math.cos(a), rz * Math.sin(a)]; });

export function rounded(w, d, r, n) {
  const out = [], hx = w / 2 - r, hz = d / 2 - r;
  for (const [cx, cz, a0] of [[hx, hz, 0], [-hx, hz, 90], [-hx, -hz, 180], [hx, -hz, 270]]) {
    for (let k = 0; k <= n; k++) { const a = ((a0 + (90 * k) / n) * Math.PI) / 180; out.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]); }
  }
  return out;
}

export function shaped({ outline, size, corner = 0, oval = false }, q) {
  if (outline) return outline;
  const [w, d] = size;
  if (oval) return ellipse(w / 2, d / 2, steps(40, q, 12));
  return corner > 0 ? rounded(w, d, Math.min(corner, w / 2, d / 2), steps(5, q, 1)) : [[w / 2, d / 2], [-w / 2, d / 2], [-w / 2, -d / 2], [w / 2, -d / 2]];
}

function resampled(outline, spacing) {
  return outline.flatMap((p, i) => {
    const r = outline[(i + 1) % outline.length], n = Math.max(1, Math.ceil(Math.hypot(...sub2(r, p)) / spacing));
    return Array.from({ length: n }, (_, k) => [p[0] + ((r[0] - p[0]) * k) / n, p[1] + ((r[1] - p[1]) * k) / n]);
  });
}

function fromBack(outline) {
  const first = outline.reduce((best, p, i) => (p[1] < outline[best][1] - 1e-9 ? i : best), 0);
  return [...outline.slice(first), ...outline.slice(0, first)];
}

export function cushion({ height, edge = 0.02, crown = 0.02, bottom = true, piping = null, bends = 4, domes: rings = 5, spacing = 0.12, material, ...shape }, q) {
  const mesh = new Mesh(), outline = fromBack(resampled(shaped(shape, q), spacing / DETAIL[q])), centre = outline.reduce((s, p) => [s[0] + p[0] / outline.length, s[1] + p[1] / outline.length], [0, 0]);
  const e = Math.min(edge, height * 0.9), ring = [...outline, outline[0]];
  const inward = ring.map((p) => unit2(sub2(centre, p)));
  const rows = [[0, 0], [0, height - e]];
  const bend = steps(bends, q, 1);
  for (let k = 1; k <= bend; k++) { const a = (k / bend) * (Math.PI / 2); rows.push([e * (1 - Math.cos(a)), height - e + e * Math.sin(a)]); }
  const P = rows.map(([inset, y]) => ring.map((p, i) => [p[0] + inward[i][0] * inset, y, p[1] + inward[i][1] * inset]));
  const lip = P[P.length - 1], domes = steps(rings, q, 2);
  for (let k = 1; k <= domes; k++) {
    const s = k / domes, rise = crown * (2 * s - s * s);
    P.push(lip.map(([x, , z]) => [x + (centre[0] - x) * s, height + rise, z + (centre[1] - z) * s]));
  }
  const middle = [centre[0], height * 0.4, centre[1]], N = smoothNormals(P, { closedU: true, outward: (p) => sub(p, middle) });
  const turns = 1 + (bend >> 1), run = travelled(ring), up = travelled(rows), sides = P.slice(0, turns + 1);
  mesh.grid(material, sides, N.slice(0, turns + 1), sides, sides.map((_, i) => run.map((u) => [u, -up[i]])));
  mesh.grid(material, P.slice(turns), N.slice(turns));
  if (bottom) mesh.polygon(material, outline.map(([x, z]) => [x, 0, z]), [0, -1, 0], triangulate(outline));
  if (piping) {
    const a = Math.PI / 4, inset = e * (1 - Math.cos(a)), y = height - e + e * Math.sin(a);
    const path = outline.map((p, i) => [p[0] + inward[i][0] * inset, y, p[1] + inward[i][1] * inset]);
    mesh.place(tube({ path, radius: piping.radius, closed: true, smooth: 0, sides: 6, up: [0, 1, 0], material: piping.material }, q), IDENTITY);
  }
  return mesh;
}

export function plate({ outline, thickness = 0.003, rise = 0, bevel = 0, back = false, material, ...shape }, q) {
  const mesh = new Mesh(), points = outline ?? shaped(shape, q), n = points.length, centre = points.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0]);
  const outward = signedArea(points) > 0 ? 1 : -1, lowest = points.reduce((best, p, i) => (p[1] < points[best][1] ? i : best), 0), run = travelled([...points, points[0]]);
  points.forEach((p, i) => {
    const r = points[(i + 1) % n], d = unit2(sub2(r, p)), normal = [d[1] * outward, -d[0] * outward, 0];
    const from = run[i] - run[lowest] + (i < lowest ? run[n] : 0), to = from + run[i + 1] - run[i];
    const corners = [[p[0], p[1], 0], [r[0], r[1], 0], [r[0], r[1], thickness], [p[0], p[1], thickness]];
    mesh.quad(material, corners, normal, corners, [[from, 0], [to, 0], [to, thickness], [from, thickness]]);
  });
  const top = bevel > 0 ? points.map((p) => { const t = unit2(sub2(centre, p)); return [p[0] + t[0] * bevel, p[1] + t[1] * bevel]; }) : points;
  if (bevel > 0) {
    points.forEach((p, i) => {
      const r = points[(i + 1) % n], d = unit2(sub2(r, p)), normal = unit([d[1] * outward, -d[0] * outward, 1]);
      mesh.quad(material, [[p[0], p[1], thickness], [r[0], r[1], thickness], [top[(i + 1) % n][0], top[(i + 1) % n][1], thickness + bevel], [top[i][0], top[i][1], thickness + bevel]], normal);
    });
  }
  const z = thickness + (bevel > 0 ? bevel : 0);
  if (rise > 0) {
    const apex = [centre[0], centre[1], z + rise];
    top.forEach((p, i) => {
      const r = top[(i + 1) % n], a = [p[0], p[1], z], b = [r[0], r[1], z];
      mesh.polygon(material, [a, b, apex], unit(cross(sub(b, a), sub(apex, a))).map((v) => v * (dot(cross(sub(b, a), sub(apex, a)), [0, 0, 1]) < 0 ? -1 : 1)), [[0, 1, 2]]);
    });
  } else mesh.polygon(material, top.map(([x, y]) => [x, y, z]), [0, 0, 1], triangulate(top));
  if (back) mesh.polygon(material, points.map(([x, y]) => [x, y, 0]), [0, 0, -1], triangulate(points));
  return mesh;
}

export const star = (points, outer, inner) => Array.from({ length: points * 2 }, (_, k) => { const a = Math.PI / 2 + (k * Math.PI) / points, r = k % 2 ? inner : outer; return [r * Math.cos(a), r * Math.sin(a)]; });

const keyed = (keys, v) => {
  const x = Math.max(0, Math.min(1, v)), i = keys.findIndex(([at], k) => k + 1 < keys.length && x <= keys[k + 1][0]);
  const [a, b] = [keys[Math.max(0, i)], keys[Math.max(0, i) + 1] ?? keys[keys.length - 1]], t = b[0] > a[0] ? (x - a[0]) / (b[0] - a[0]) : 0, ease = (1 - Math.cos(Math.PI * t)) / 2;
  return a[1] + (b[1] - a[1]) * ease;
};

export function drape({ height, widths, shifts = [[0, 0], [1, 0]], depths = [[0, 0.03], [1, 0.03]], bulges = [[0, 0], [1, 0]], folds = 6, per = 6, rows = 18, thickness = 0.008, phase = 0, material }, q) {
  const mesh = new Mesh(), across = folds * steps(per, q, 2), down = steps(rows, q, 2);
  const surface = (offset) => Array.from({ length: down + 1 }, (_, i) => {
    const v = i / down, w = keyed(widths, v), c = keyed(shifts, v), a = keyed(depths, v), b = keyed(bulges, v), y = -v * height;
    return Array.from({ length: across + 1 }, (_, j) => {
      const u = j / across, wave = Math.sin(TAU * (u * folds + phase)), bow = Math.sin(Math.PI * u);
      return [c + (u - 0.5) * w, y, a * wave + b * bow + offset];
    });
  });
  const front = surface(thickness / 2), back = surface(-thickness / 2);
  mesh.grid(material, front, smoothNormals(front, { outward: () => [0, 0, 1] }), front, hung(front));
  mesh.grid(material, back, smoothNormals(back, { outward: () => [0, 0, -1] }), back, hung(back, -1));
  const edge = (rows, normal) => mesh.grid(material, rows, rows.map((row) => row.map(() => normal)));
  edge([front[down], back[down]], [0, -1, 0]);
  edge([front.map((row) => row[0]), back.map((row) => row[0])], [-1, 0, 0]);
  edge([front.map((row) => row[across]), back.map((row) => row[across])], [1, 0, 0]);
  return mesh;
}

export function model({ from, to, material, triangles }) {
  const mesh = new Mesh(), { position, normal, indices } = triangles, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], position[i + k]); hi[k] = Math.max(hi[k], position[i + k]); }
  const box = from.map((v, k) => Math.abs(to[k] - v)), size = hi.map((v, k) => v - lo[k]), k = Math.min(...box.map((b, a) => b / (size[a] || 1)));
  const target = from.map((v, a) => (v + to[a]) / 2), source = lo.map((v, a) => (v + hi[a]) / 2);
  const ids = [];
  for (let i = 0; i < position.length; i += 3) {
    const p = [0, 1, 2].map((a) => target[a] + (position[i + a] - source[a]) * k);
    ids.push(mesh.vert(material, p, [normal[i], normal[i + 1], normal[i + 2]]));
  }
  for (let t = 0; t < indices.length; t += 3) mesh.part(material).idx.push(ids[indices[t]], ids[indices[t + 1]], ids[indices[t + 2]]);
  return mesh;
}

const UPRIGHT_TO_FRONT = turned([90, 0, 0]);

export function knob({ radius = 0.012, reach = 0.022, material }, q) {
  const r = radius;
  const profile = [[0, 0], [r * 0.7, 0], [r * 0.4, reach * 0.35], [r * 0.95, reach * 0.62], [r * 0.85, reach * 0.9], [0, reach]];
  return new Mesh().place(lathe({ profile, sides: 8, material }, q), UPRIGHT_TO_FRONT);
}

function stud({ radius = 0.008, height = 0.005, material }, q) {
  const profile = [[0, 0], [radius, 0], [radius * 0.72, height * 0.78], [0, height]];
  return new Mesh().place(lathe({ profile, sides: 6, material }, q), UPRIGHT_TO_FRONT);
}

function drawer({ size: [w, h], depth = 0.02, gap = 0.003, wood, pull, label, card, bevel = 0.003 }, q) {
  const mesh = new Mesh(), hw = w / 2 - gap / 2, hh = h / 2 - gap / 2;
  mesh.place(block({ from: [-hw, -hh, -depth], to: [hw, hh, 0], bevel, grain: 'x', hide: ['-z'], material: wood }, q), IDENTITY);
  if (pull) mesh.place(knob({ radius: Math.min(w, h) * 0.1, reach: Math.min(w, h) * 0.15, material: pull }, q), moved([0, -h * 0.12, 0]));
  if (label && q < 2) {
    const lw = w * 0.38, lh = h * 0.17, y = h * 0.2, rim = Math.min(lw, lh) * 0.16;
    mesh.place(block({ from: [-lw / 2, -lh / 2, 0], to: [lw / 2, lh / 2, 0.0025], hide: ['-z'], material: label }), moved([0, y, 0]));
    if (card) mesh.quad(card, [[-lw / 2 + rim, y - lh / 2 + rim, 0.0027], [lw / 2 - rim, y - lh / 2 + rim, 0.0027], [lw / 2 - rim, y + lh / 2 - rim, 0.0027], [-lw / 2 + rim, y + lh / 2 - rim, 0.0027]], [0, 0, 1]);
  }
  return mesh;
}

function hinge({ length = 0.12, radius = 0.016, leaf = [0.05, 0.002], barrel, plate: leafMaterial }, q) {
  const mesh = new Mesh(), r = radius, half = length / 2, groove = 0.003;
  const knuckle = (y0, y1) => [[r * 0.98, y0], [r, y0 + 0.002], [r, y1 - 0.002], [r * 0.98, y1]];
  const profile = [[0, -half - r * 0.8], [r * 0.55, -half - r * 0.6], [r * 0.45, -half], ...knuckle(-half, -groove), [r * 0.84, -groove], [r * 0.84, groove], ...knuckle(groove, half), [r * 0.45, half], [r * 0.55, half + r * 0.6], [0, half + r * 0.8]];
  mesh.place(lathe({ profile, sides: 10, material: barrel }, q), IDENTITY);
  if (leafMaterial) mesh.place(block({ from: [-leaf[0], -half, -leaf[1]], to: [-r * 0.6, half, leaf[1]], bevel: 0.001, material: leafMaterial }, q), IDENTITY);
  return mesh;
}

function gear(teeth, outer, inner, share = 0.5) {
  const out = [], pitch = TAU / teeth, flank = pitch * 0.12, tip = pitch * share * 0.5 - flank;
  for (let k = 0; k < teeth; k++) {
    const c = k * pitch;
    for (const [a, r] of [[c - tip - 2 * flank, inner], [c - tip, outer], [c + tip, outer], [c + tip + 2 * flank, inner]]) out.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return out;
}

function helix(radius, pitch, turns, per = 12) {
  return Array.from({ length: Math.round(turns * per) + 1 }, (_, k) => { const a = (k / per) * TAU; return [radius * Math.cos(a), (k / per) * pitch, radius * Math.sin(a)]; });
}

function lattice(seed) {
  const random = seeded(seed), table = Array.from({ length: 512 }, () => random());
  const hash = (x, y, z) => table[(((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % 512];
  const ease = (t) => t * t * (3 - 2 * t);
  return ([x, y, z]) => {
    const i = [Math.floor(x), Math.floor(y), Math.floor(z)], f = [x - i[0], y - i[1], z - i[2]].map(ease);
    const corner = (a, b, c) => hash(i[0] + a, i[1] + b, i[2] + c);
    const along = (b, c) => corner(0, b, c) + (corner(1, b, c) - corner(0, b, c)) * f[0];
    const plane = (c) => along(0, c) + (along(1, c) - along(0, c)) * f[1];
    return plane(0) + (plane(1) - plane(0)) * f[2] - 0.5;
  };
}

function landField({ seed = 1, scale = 1.6, octaves = 5, bias = 0 }) {
  const noise = lattice(seed);
  return (d) => {
    let sum = 0, amplitude = 1, frequency = scale, total = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amplitude * noise(mul(d, frequency).map((v, k) => v + o * 17.3 + k * 5.1));
      total += amplitude; amplitude *= 0.5; frequency *= 2.03;
    }
    return sum / total + bias;
  };
}

function icosphere(level) {
  const t = (1 + Math.sqrt(5)) / 2;
  let points = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let l = 0; l < level; l++) {
    const middles = new Map(), middle = (a, b) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (!middles.has(key)) { middles.set(key, points.length); points.push(unit(lerp(points[a], points[b], 0.5))); }
      return middles.get(key);
    };
    faces = faces.flatMap(([a, b, c]) => { const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
  }
  return faces.map((face) => face.map((i) => points[i]));
}

function split(polygon, value, level) {
  const above = [], below = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length], va = value(a) - level, vb = value(b) - level;
    (va >= 0 ? above : below).push(a);
    if ((va >= 0) !== (vb >= 0)) { const cut = lerp(a, b, va / (va - vb)); above.push(cut); below.push(cut); }
  });
  return [above, below];
}

export function globe({ radius, detail = 4, material, lands = [], lines = [], ...field }, q) {
  const mesh = new Mesh(), height = landField(field), latitude = (p) => unit(p)[1];
  const paint = (polygon, m) => {
    if (polygon.length < 3) return;
    const points = polygon.map((p) => mul(unit(p), radius));
    for (let k = 1; k + 1 < points.length; k++) {
      const corners = [points[0], points[k], points[k + 1]];
      mesh.polygon(m, corners, unit(add(add(corners[0], corners[1]), corners[2])), [[0, 1, 2]]);
    }
  };
  for (const face of icosphere(Math.max(1, detail - q))) {
    let rest = [face];
    for (const [at, width, m] of lines) {
      rest = rest.flatMap((polygon) => {
        const [north, under] = split(polygon, latitude, at + width), [on, south] = split(under, latitude, at - width);
        paint(on, m);
        return [north, south].filter((p) => p.length >= 3);
      });
    }
    for (let polygon of rest) {
      for (let k = lands.length - 1; k >= 0; k--) {
        const [above, below] = split(polygon, (p) => height(unit(p)), lands[k][0]);
        paint(above, lands[k][1]);
        polygon = below;
        if (polygon.length < 3) break;
      }
      paint(polygon, material);
    }
  }
  for (const part of Object.values(mesh.parts)) {
    for (let i = 0; i < part.pos.length; i += 3) part.nrm.splice(i, 3, ...unit(part.pos.slice(i, i + 3)));
  }
  return mesh;
}

const within = (random, [low, high]) => low + random() * (high - low);

export function row({ from, to, width = [0.02, 0.05], height = [0.75, 1], depth = [0.85, 1], gap = 0.001, bevel = 0.001, materials, trim = null, seed = 1, grain = 'y' }, q) {
  const mesh = new Mesh(), random = seeded(seed), lo = from.map((v, k) => Math.min(v, to[k])), hi = from.map((v, k) => Math.max(v, to[k]));
  const [, h, d] = hi.map((v, k) => v - lo[k]);
  for (let x = lo[0], nth = 0; ;) {
    const w = within(random, width), tall = h * within(random, height), deep = d * within(random, depth), material = materials[Math.floor(random() * materials.length)];
    if (x + w > hi[0]) break;
    const front = hi[2];
    mesh.place(block({ from: [x, lo[1], front - deep], to: [x + w, lo[1] + tall, front], bevel, grain, hide: ['-y', '-z'], material }, q), IDENTITY, { seed: ++nth });
    if (trim && q < 2) {
      for (const at of [0.12, 0.84]) mesh.place(block({ from: [x + w * 0.04, lo[1] + tall * at, front], to: [x + w * 0.96, lo[1] + tall * at + Math.min(0.012, tall * 0.05), front + 0.0012], hide: ['-x', '+x', '-y', '+y', '-z'], material: trim }, q), IDENTITY, { seed: nth });
    }
    x += w + gap;
  }
  return mesh;
}

export const BUILDERS = { block, lathe, fluted, sweep, tube, cushion, plate, drape, model, knob, stud, drawer, hinge, globe, row, painted, ...GOODS };

export function outlineOf(spec, q) {
  if (!spec || Array.isArray(spec)) return spec;
  if (spec.ellipse) return ellipse(spec.ellipse[0] / 2, spec.ellipse[1] / 2, steps(spec.sides ?? 40, q, 12), spec.from ?? 0);
  if (spec.rounded) return rounded(spec.rounded[0], spec.rounded[1], spec.corner, steps(spec.sides ?? 5, q, 1));
  if (spec.star) return star(...spec.star);
  if (spec.gear) return gear(...spec.gear);
  if (spec.helix) { const [radius, pitch, turns, per = 12] = spec.helix; return helix(radius, pitch, turns, steps(per, q, 4)); }
  if (spec.ring) return ellipse(spec.ring[0], spec.ring[1] ?? spec.ring[0], steps(spec.sides ?? 24, q, 8)).map(([x, z]) => [x, 0, z]);
  throw new Error(`outline ${JSON.stringify(spec)} is not a list of points, an ellipse, a rounded rectangle, a star, a gear, a helix or a ring`);
}
