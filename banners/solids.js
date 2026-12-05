const TAU = Math.PI * 2;

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function frameOf(axis) {
  const w = norm(axis), side = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u = norm(cross(side, w));
  return { u, v: cross(w, u), w };
}

export function lathe(g, mat, profile, sides, { at = [0, 0, 0], axis = [0, 1, 0] } = {}) {
  const { u, v, w } = frameOf(axis), slope = profile.map((_, i) => {
    const a = profile[Math.max(0, i - 1)], b = profile[Math.min(profile.length - 1, i + 1)];
    const dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1;
    return [dy / l, -dr / l];
  });
  const ring = (k) => { const a = (k / sides) * TAU; return add(mul(u, Math.cos(a)), mul(v, Math.sin(a))); };
  const P = profile.map(([r, y]) => Array.from({ length: sides + 1 }, (_, k) => add(at, add(mul(ring(k), r), mul(w, y)))));
  const N = slope.map(([nr, ny]) => Array.from({ length: sides + 1 }, (_, k) => norm(add(mul(ring(k), nr), mul(w, ny)))));
  g.grid(mat, P, N);
  const [r0, y0] = profile[0], [r1, y1] = profile[profile.length - 1];
  if (r0 > 1e-5) g.fan(mat, Array.from({ length: sides }, (_, k) => add(at, add(mul(ring(k), r0), mul(w, y0)))), mul(w, -1));
  if (r1 > 1e-5) g.fan(mat, Array.from({ length: sides }, (_, k) => add(at, add(mul(ring(k), r1), mul(w, y1)))), w);
}

export function ball(g, mat, at, radius, sides, axis = [0, 1, 0]) {
  const rows = Math.max(3, Math.round(sides / 2));
  lathe(g, mat, Array.from({ length: rows + 1 }, (_, i) => { const a = -Math.PI / 2 + (Math.PI * i) / rows; return [radius * Math.cos(a), radius * Math.sin(a)]; }), sides, { at, axis });
}

export function rod(g, mat, a, b, radius, sides) {
  const d = sub(b, a);
  lathe(g, mat, [[radius, 0], [radius, Math.hypot(d[0], d[1], d[2])]], sides, { at: a, axis: d });
}

export function tube(g, mat, path, radius, sides) {
  const n = path.length, T = path.map((_, i) => norm(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)])));
  let normal = frameOf(T[0]).u;
  const P = [], N = [];
  for (let i = 0; i < n; i++) {
    normal = norm(sub(normal, mul(T[i], dot(normal, T[i]))));
    const binormal = cross(T[i], normal), prow = [], nrow = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * TAU, out = add(mul(normal, Math.cos(a)), mul(binormal, Math.sin(a)));
      prow.push(add(path[i], mul(out, radius)));
      nrow.push(out);
    }
    P.push(prow);
    N.push(nrow);
  }
  g.grid(mat, P, N);
}

export function slab(g, mat, [x0, y0, z0], [x1, y1, z1]) {
  const c = (x, y, z) => [[x0, x1][x], [y0, y1][y], [z0, z1][z]];
  g.quad(mat, c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1), [0, 0, 1]);
  g.quad(mat, c(1, 0, 0), c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), [0, 0, -1]);
  g.quad(mat, c(1, 0, 1), c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), [1, 0, 0]);
  g.quad(mat, c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0), [-1, 0, 0]);
  g.quad(mat, c(0, 1, 1), c(1, 1, 1), c(1, 1, 0), c(0, 1, 0), [0, 1, 0]);
  g.quad(mat, c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1), [0, -1, 0]);
}
