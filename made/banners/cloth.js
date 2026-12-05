import { makeRng } from '../../engine/shared/grid.js';
import { add, cross, mul, norm, sub, lathe } from './solids.js';
import { emblemQuads } from './emblems.js';

const TAU = Math.PI * 2;
const STEP = 1e-3;
const LIFT = 0.004;
const LAYER = 0.0015;
const DOWN = [0, -1, 0];

const EDGES = {
  square: { short: () => 0, tips: (n) => [0, 1], kinks: () => [] },
  pointed: { short: (t) => Math.abs(2 * t - 1), tips: () => [0, 0.5, 1], kinks: () => [0.5] },
  swallowtail: { short: (t) => 1 - Math.abs(2 * t - 1), tips: () => [0, 1], kinks: () => [0.5] },
  rounded: { short: (t) => 1 - Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)), tips: () => [0.5], kinks: () => [] },
  dags: {
    short: (t, n) => { const f = (t * n) % 1; return 1 - Math.abs(2 * f - 1); },
    tips: (n) => Array.from({ length: n + 1 }, (_, k) => k / n),
    kinks: (n) => Array.from({ length: 2 * n - 1 }, (_, k) => (k + 1) / (2 * n)),
  },
};

export const CLOTH_EDGES = Object.keys(EDGES);

export function surface(cloth, { across, reach, hanging = true, offset = 0 }) {
  const edge = EDGES[cloth.shape ?? 'square'];
  if (!edge) throw new Error(`no cloth shape ${cloth.shape}: one of ${CLOTH_EDGES.join(', ')}`);
  const tail = cloth.tail ?? 0, n = cloth.dags ?? 3, rng = makeRng(cloth.seed ?? 1, 'cloth');
  const waves = [[cloth.folds ?? 4, 1], [(cloth.folds ?? 4) * 1.7, 0.35], [0.8, 0.3]].map(([f, a]) => ({ f, a, phase: rng() * TAU }));
  const depth = (cloth.depth ?? 0.04) * across, sag = (cloth.sag ?? 0.08) * across;
  const length = (t) => reach * (1 - tail * edge.short(t, n));
  const flat = (t, s) => (hanging ? [(t - 0.5) * across, s * length(t)] : [s * length(t), t * across]);
  const folded = ([px, py]) => {
    const t = px / across + 0.5, gathered = 0.2 + 0.8 * Math.min(1, py / (0.55 * reach));
    return [px, -py, depth * gathered * waves.reduce((sum, w) => sum + w.a * Math.sin(TAU * w.f * t + w.phase), 0)];
  };
  const flying = ([px, py]) => {
    const out = Math.max(0, px / reach), swell = out ** 0.8;
    return [offset + px, -py - sag * out * out, depth * swell * (Math.sin(TAU * (cloth.folds ?? 2) * out * 0.5 - waves[0].phase + (0.9 * py) / across) + 0.3 * Math.sin(TAU * 1.3 * out + waves[1].phase))];
  };
  const at = hanging ? folded : flying;
  const normal = ([px, py]) => norm(cross(sub(at([px, py + STEP]), at([px, py - STEP])), sub(at([px + STEP, py]), at([px - STEP, py]))));
  const on = (p, lift) => add(at(p), mul(normal(p), lift));
  const columns = (count) => [...new Set([...Array.from({ length: count + 1 }, (_, i) => i / count), ...edge.kinks(n)].map((t) => Math.round(t * 1e6) / 1e6))].sort((a, b) => a - b);
  return { across, reach, hanging, length, flat, at, normal, on, columns, tips: () => (cloth.tips ?? edge.tips(n)).map((t) => Math.min(1, Math.max(0, t))) };
}

export function pictureFace(S, { columns, rows }) {
  const T = S.columns(columns), V = Array.from({ length: rows + 1 }, (_, j) => j / rows);
  const box = S.hanging ? [S.across, S.reach] : [S.reach, S.across];
  const uvOf = ([px, py]) => (S.hanging ? [px / S.across + 0.5, 0.5 + (py - box[1] / 2) / S.across] : [px / box[0], 0.5 + (py - box[1] / 2) / box[0]]);
  return {
    points: V.map((s) => T.map((t) => S.at(S.flat(t, s)))),
    normals: V.map((s) => T.map((t) => S.normal(S.flat(t, s)))),
    uvs: V.map((s) => T.map((t) => uvOf(S.flat(t, s)))),
  };
}

export function clothSheet(g, mat, S, { columns, rows, thick }) {
  const T = S.columns(columns), V = Array.from({ length: rows + 1 }, (_, j) => j / rows);
  for (const side of [1, -1]) {
    const P = V.map((s) => T.map((t) => S.on(S.flat(t, s), (side * thick) / 2)));
    const N = V.map((s) => T.map((t) => mul(S.normal(S.flat(t, s)), side)));
    g.grid(mat, P, N);
  }
  const rim = (points) => {
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]], n = S.normal(a), along = sub(S.at(b), S.at(a)), out = norm(cross(along, n));
      g.quad(mat, S.on(a, thick / 2), S.on(b, thick / 2), S.on(b, -thick / 2), S.on(a, -thick / 2), out);
    }
  };
  rim(V.map((s) => S.flat(0, s)));
  rim([...V].reverse().map((s) => S.flat(1, s)));
  rim(T.map((t) => S.flat(t, 1)));
  rim([...T].reverse().map((t) => S.flat(t, 0)));
  return T;
}

function patch(g, mat, S, [a, b, c, d], cell, lift, side) {
  const span = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const nu = Math.max(1, Math.ceil(Math.max(span(a, b), span(d, c)) / cell)), nv = Math.max(1, Math.ceil(Math.max(span(a, d), span(b, c)) / cell));
  const P = [], N = [];
  for (let j = 0; j <= nv; j++) {
    const v = j / nv, row = [], nrow = [];
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, top = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], bottom = [d[0] + (c[0] - d[0]) * u, d[1] + (c[1] - d[1]) * u];
      const p = [top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v];
      row.push(S.on(p, side * lift));
      nrow.push(mul(S.normal(p), side));
    }
    P.push(row);
    N.push(nrow);
  }
  g.grid(mat, P, N);
}

function strip(S, t0, t1, s0, s1) {
  return [S.flat(t0, s0), S.flat(t1, s0), S.flat(t1, s1), S.flat(t0, s1)];
}

export function border(g, keyOf, S, spec, { thick, cell, sides }) {
  const width = spec.width * S.across, line = spec.line && { inset: spec.line.inset * S.across, width: spec.line.width * S.across, colour: spec.line.colour ?? spec.colour };
  const layers = [{ inset: 0, width, colour: spec.colour }, ...(line ? [line] : [])], T = S.columns(Math.max(8, Math.round(S.across / cell)));
  const sOf = (t, d) => Math.max(0, Math.min(1, d / S.length(t))), runs = Math.max(2, Math.ceil(S.reach / cell));
  layers.forEach((layer, k) => {
    const quads = [], lift = thick / 2 + LIFT + k * LAYER, t0 = layer.inset / S.across, t1 = (layer.inset + layer.width) / S.across;
    for (let r = 0; r < runs; r++) {
      const a = r / runs, b = (r + 1) / runs;
      quads.push(strip(S, t0, t1, a, b), strip(S, 1 - t1, 1 - t0, a, b));
    }
    const ends = T.filter((t) => t >= t0 && t <= 1 - t0);
    for (let i = 0; i + 1 < ends.length; i++) {
      const [ta, tb] = [ends[i], ends[i + 1]], at = (t, d) => S.flat(t, 1 - sOf(t, d)), from = (t, d) => S.flat(t, sOf(t, d));
      quads.push([at(ta, layer.inset + layer.width), at(tb, layer.inset + layer.width), at(tb, layer.inset), at(ta, layer.inset)]);
      if (spec.top) quads.push([from(ta, layer.inset), from(tb, layer.inset), from(tb, layer.inset + layer.width), from(ta, layer.inset + layer.width)]);
    }
    for (const side of sides) for (const quad of quads) patch(g, keyOf(layer.colour), S, quad, cell, lift, side);
  });
}

export function emblem(g, keyOf, S, parts, { thick, cell, sides }) {
  const centre = ([ax, ay]) => (S.hanging ? [ax * S.across, ay * S.reach] : [ax * S.reach, ay * S.across]);
  parts.forEach((part, k) => {
    const [cx, cy] = centre(part.at ?? (S.hanging ? [0, 0.35] : [0.42, 0.5])), scale = (part.scale ?? 0.3) * S.across, lift = thick / 2 + LIFT + (k + 2) * LAYER;
    const quads = emblemQuads({ ...part, at: [0, 0], scale: 1 }).map((quad) => quad.map(([ex, ey]) => [cx + ex * scale, cy - ey * scale]));
    for (const side of sides) for (const quad of quads) patch(g, keyOf(part.colour ?? 'gold'), S, quad, cell, lift, side);
  });
}
export function fringe(g, mat, S, spec, { teeth, thick }) {
  const length = spec.length * S.across, T = Array.from({ length: teeth + 1 }, (_, i) => i / teeth);
  const hang = (t) => (S.hanging ? DOWN : norm(sub(S.at(S.flat(t, 1)), S.at(S.flat(t, 0.98)))));
  for (const side of [1, -1]) {
    const P = [T.map((t) => S.on(S.flat(t, 1), (side * thick) / 2)), T.map((t, i) => add(S.on(S.flat(t, 1), (side * thick) / 2), mul(hang(t), length * (i % 2 ? 0.62 : 1))))];
    const N = P.map((row) => T.map((t) => mul(S.normal(S.flat(t, 1)), side)));
    g.grid(mat, P, N);
  }
}

function tassel(g, mat, top, length, sides) {
  const cord = length * 0.22, head = length * 0.13, skirt = length * 0.65, r = length * 0.075;
  lathe(g, mat, [[r * 0.28, 0], [r * 0.28, cord], [r * 0.9, cord + head * 0.2], [r * 1.2, cord + head * 0.55], [r * 0.95, cord + head], [r * 0.7, cord + head * 1.15], [r * 1.05, cord + head * 1.3], [r * 1.45, cord + head * 1.3 + skirt * 0.5], [r * 1.75, cord + head * 1.3 + skirt], [r * 0.6, cord + head * 1.3 + skirt * 1.02]], sides, { at: top, axis: DOWN });
}

export function tassels(g, mat, S, spec, { sides }) {
  const length = spec.length * S.across;
  const count = Math.max(2, Math.round(1 / (spec.spacing ?? 0.1))), ts = spec.along === 'edge' ? Array.from({ length: count + 1 }, (_, i) => i / count) : S.tips();
  for (const t of ts) tassel(g, mat, S.at(S.flat(t, 1)), length, sides);
  return length;
}
