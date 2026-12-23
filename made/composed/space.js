export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);

export const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const unit2 = ([x, y]) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

export const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

export const moved = ([x, y, z]) => [1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, z];
export const scaled = ([x, y, z]) => [x, 0, 0, 0, y, 0, 0, 0, z, 0, 0, 0];

export function turned([rx, ry, rz]) {
  const [cx, sx, cy, sy, cz, sz] = [rx, ry, rz].flatMap((a) => [Math.cos(a * DEG), Math.sin(a * DEG)]);
  const X = [1, 0, 0, 0, cx, sx, 0, -sx, cx, 0, 0, 0], Y = [cy, 0, -sy, 0, 1, 0, sy, 0, cy, 0, 0, 0], Z = [cz, sz, 0, -sz, cz, 0, 0, 0, 1, 0, 0, 0];
  return then(then(X, Y), Z);
}

export function then(first, second) {
  const out = new Array(12);
  for (let c = 0; c < 4; c++) {
    const p = c < 3 ? [first[3 * c], first[3 * c + 1], first[3 * c + 2]] : null;
    const v = c < 3 ? direct(second, p) : at(second, [first[9], first[10], first[11]]);
    out.splice(3 * c, 3, ...v);
  }
  return out;
}

export const at = (m, p) => [m[0] * p[0] + m[3] * p[1] + m[6] * p[2] + m[9], m[1] * p[0] + m[4] * p[1] + m[7] * p[2] + m[10], m[2] * p[0] + m[5] * p[1] + m[8] * p[2] + m[11]];
const direct = (m, p) => [m[0] * p[0] + m[3] * p[1] + m[6] * p[2], m[1] * p[0] + m[4] * p[1] + m[7] * p[2], m[2] * p[0] + m[5] * p[1] + m[8] * p[2]];
export const determinant = (m) => dot([m[0], m[1], m[2]], cross([m[3], m[4], m[5]], [m[6], m[7], m[8]]));

export function normalMatrix(m) {
  const a = [m[0], m[1], m[2]], b = [m[3], m[4], m[5]], c = [m[6], m[7], m[8]];
  return [cross(b, c), cross(c, a), cross(a, b)];
}

export const normalOf = (rows, n) => unit(add(add(mul(rows[0], n[0]), mul(rows[1], n[1])), mul(rows[2], n[2])));

export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    // mulberry32: one 32-bit step, then two xorshift-multiply mixes
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedOf(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function seedWith(seed, inner) {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ inner;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

export function signedArea(points) {
  let sum = 0;
  points.forEach((p, i) => { const q = points[(i + 1) % points.length]; sum += p[0] * q[1] - q[0] * p[1]; });
  return sum / 2;
}

export function triangulate(polygon) {
  const n = polygon.length, order = signedArea(polygon) > 0 ? [...polygon.keys()] : [...polygon.keys()].reverse(), out = [];
  const convex = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 1e-12;
  const inside = (p, a, b, c) => [[a, b], [b, c], [c, a]].every(([u, v]) => (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]) >= -1e-12);
  let guard = n * n;
  while (order.length > 3 && guard-- > 0) {
    let cut = false;
    for (let i = 0; i < order.length; i++) {
      const [ia, ib, ic] = [order[(i + order.length - 1) % order.length], order[i], order[(i + 1) % order.length]], [a, b, c] = [polygon[ia], polygon[ib], polygon[ic]];
      if (!convex(a, b, c) || order.some((k) => k !== ia && k !== ib && k !== ic && inside(polygon[k], a, b, c))) continue;
      out.push([ia, ib, ic]);
      order.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (order.length === 3) out.push(order.slice());
  return out;
}
