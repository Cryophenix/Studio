import { flag, numberAs } from '../../tools/cli.mjs';

const MOST_CELLS = 512;
const SAMPLE = 10000;
const SHARE_OF_SIZE = 0.01;

export const command = {
  name: 'probe floating',
  usage: `usage: node studio/bin/studio.mjs probe floating <model.glb | node path>... [--tolerance <m>] [--ground <y>] [--most <n>] [--json]
  a part is a piece of surface joined at its corners; it floats when it touches neither the ground plane nor,
  through other parts, anything that does; a node path takes the still props of the node and every place under it, placed as the scene places them.
  One line per floating part, exit 1 when any floats`,
  flags: [
    flag('--tolerance <m>', `largest gap still counted as touching (default: ${SHARE_OF_SIZE * 100}% of the model's largest side)`, { as: numberAs('takes metres, 0 or more', (n) => n >= 0) }),
    flag('--ground <y>', "height of the ground plane (default: a node's level, else the lowest point of each model)", { as: numberAs('takes metres') }),
    flag('--most <n>', 'floating parts printed per model, largest first', { default: '20', as: numberAs('takes a whole number', (n) => Number.isInteger(n) && n >= 0) }),
    flag('--json', 'prints every finding as JSON'),
  ],
  check: (options) => {
    if (!options.args.length) throw new Error('give at least one .glb or node path');
    return options;
  },
};

function unionFind(size) {
  const parent = Int32Array.from({ length: size }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const join = (a, b) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent[rb] = ra;
  };
  return { find, join };
}

function surfaceOf(model) {
  const count = model.parts.reduce((sum, part) => sum + part.indices.length / 3, 0);
  const corners = new Float64Array(count * 9), owner = new Uint32Array(count);
  let t = 0;
  model.parts.forEach((part, p) => {
    const position = part.attributes.POSITION.values;
    for (let i = 0; i < part.indices.length; i += 3, t++) {
      for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) corners[t * 9 + k * 3 + a] = position[part.indices[i + k] * 3 + a];
      owner[t] = p;
    }
  });
  return { corners, owner, count };
}

function piecesOf({ corners, count }) {
  const { find, join } = unionFind(count), first = new Map();
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 3; k++) {
      const at = t * 9 + k * 3, key = `${corners[at]},${corners[at + 1]},${corners[at + 2]}`;
      if (first.has(key)) join(first.get(key), t);
      else first.set(key, t);
    }
  }
  const number = new Map(), piece = new Uint32Array(count);
  for (let t = 0; t < count; t++) {
    const root = find(t);
    if (!number.has(root)) number.set(root, number.size);
    piece[t] = number.get(root);
  }
  return { piece, pieces: number.size };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossed = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const point = (c, i) => [c[i], c[i + 1], c[i + 2]];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const along = (a, d, s) => [a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s];
const clamp = (x) => Math.max(0, Math.min(1, x));

function pointToTriangle(p, a, b, c) {
  const ab = minus(b, a), ac = minus(c, a), ap = minus(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return dot(ap, ap);
  const bp = minus(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return dot(bp, bp);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const q = minus(p, along(a, ab, d1 / (d1 - d3))); return dot(q, q); }
  const cp = minus(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return dot(cp, cp);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const q = minus(p, along(a, ac, d2 / (d2 - d6))); return dot(q, q); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const q = minus(p, along(b, minus(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)))); return dot(q, q); }
  const denominator = 1 / (va + vb + vc);
  const q = minus(p, along(along(a, ab, vb * denominator), ac, vc * denominator));
  return dot(q, q);
}

function segmentToSegment(p1, q1, p2, q2) {
  const d1 = minus(q1, p1), d2 = minus(q2, p2), r = minus(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s = 0, t = 0;
  if (a <= 1e-30 && e <= 1e-30) return dot(r, r);
  if (a <= 1e-30) t = clamp(f / e);
  else {
    const c = dot(d1, r);
    if (e <= 1e-30) s = clamp(-c / a);
    else {
      const b = dot(d1, d2), denominator = a * e - b * b;
      s = denominator > 0 ? clamp((b * f - c * e) / denominator) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
    }
  }
  const gap = minus(along(p1, d1, s), along(p2, d2, t));
  return dot(gap, gap);
}

export function segmentCrosses(p, q, a, b, c) {
  const d = minus(q, p), e1 = minus(b, a), e2 = minus(c, a), h = crossed(d, e2), det = dot(e1, h);
  if (Math.abs(det) < 1e-30) return false;
  const s = minus(p, a), u = dot(s, h) / det;
  if (u < 0 || u > 1) return false;
  const qv = crossed(s, e1), v = dot(d, qv) / det;
  if (v < 0 || u + v > 1) return false;
  const t = dot(e2, qv) / det;
  return t >= 0 && t <= 1;
}

function touching(c, s, t, reach) {
  const A = [point(c, s * 9), point(c, s * 9 + 3), point(c, s * 9 + 6)], B = [point(c, t * 9), point(c, t * 9 + 3), point(c, t * 9 + 6)];
  for (const [P, Q] of [[A, B], [B, A]]) for (const p of P) if (pointToTriangle(p, ...Q) <= reach) return true;
  for (const [P, Q] of [[A, B], [B, A]]) for (let k = 0; k < 3; k++) if (segmentCrosses(P[k], P[(k + 1) % 3], ...Q)) return true;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (segmentToSegment(A[i], A[(i + 1) % 3], B[j], B[(j + 1) % 3]) <= reach) return true;
  return false;
}

function boxesOf({ corners, count }) {
  const boxes = new Float64Array(count * 6);
  for (let t = 0; t < count; t++) {
    for (let a = 0; a < 3; a++) {
      const values = [corners[t * 9 + a], corners[t * 9 + 3 + a], corners[t * 9 + 6 + a]];
      boxes[t * 6 + a] = Math.min(...values);
      boxes[t * 6 + 3 + a] = Math.max(...values);
    }
  }
  return boxes;
}

function linked(surface, piece, pieces, tolerance) {
  const { corners, count } = surface, boxes = boxesOf(surface), groups = unionFind(pieces + 1);
  const reach = tolerance * tolerance, half = tolerance / 2;
  const near = (s, t) => [0, 1, 2].every((a) => boxes[s * 6 + a] - tolerance <= boxes[t * 6 + 3 + a] && boxes[t * 6 + a] - tolerance <= boxes[s * 6 + 3 + a]);
  const test = (s, t) => {
    const [ps, pt] = [groups.find(piece[s]), groups.find(piece[t])];
    if (ps !== pt && near(s, t) && touching(corners, s, t, reach)) groups.join(ps, pt);
  };
  const step = Math.max(1, Math.floor(count / SAMPLE));
  const extents = [];
  for (let t = 0; t < count; t += step) extents.push(Math.max(...[0, 1, 2].map((a) => boxes[t * 6 + 3 + a] - boxes[t * 6 + a])));
  extents.sort((a, b) => a - b);
  const cell = Math.max(tolerance * 2, extents[Math.floor(extents.length / 2)] ?? 0, 1e-6);
  const cells = new Map(), large = [];
  for (let t = 0; t < count; t++) {
    const lo = [0, 1, 2].map((a) => Math.floor((boxes[t * 6 + a] - half) / cell)), hi = [0, 1, 2].map((a) => Math.floor((boxes[t * 6 + 3 + a] + half) / cell));
    if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > MOST_CELLS) {
      large.push(t);
      continue;
    }
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) {
      const key = `${i},${j},${k}`;
      const list = cells.get(key);
      if (list) list.push(t);
      else cells.set(key, [t]);
    }
  }
  for (const list of cells.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) test(list[i], list[j]);
  for (const s of large) for (let t = 0; t < count; t++) if (t !== s) test(s, t);
  return groups;
}

function floatingIn({ name, model, ground: placeGround }, { tolerance: given, ground: groundAt }) {
  const surface = surfaceOf(model);
  const { piece, pieces } = piecesOf(surface);
  const boxes = Array.from({ length: pieces }, () => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], triangles: 0, names: new Set() }));
  for (let t = 0; t < surface.count; t++) {
    const box = boxes[piece[t]], part = model.parts[surface.owner[t]];
    box.triangles++;
    box.names.add(`${part.source}/${model.materials[part.material].name}`);
    for (let k = 0; k < 9; k++) {
      const a = k % 3, value = surface.corners[t * 9 + k];
      if (value < box.min[a]) box.min[a] = value;
      if (value > box.max[a]) box.max[a] = value;
    }
  }
  const ground = groundAt ?? placeGround ?? boxes.reduce((lowest, box) => Math.min(lowest, box.min[1]), Infinity);
  const side = Math.max(...[0, 1, 2].map((a) => boxes.reduce((m, box) => Math.max(m, box.max[a]), -Infinity) - boxes.reduce((m, box) => Math.min(m, box.min[a]), Infinity)));
  const tolerance = given ?? side * SHARE_OF_SIZE;
  const groups = linked(surface, piece, pieces, tolerance);
  boxes.forEach((box, p) => { if (box.min[1] - ground <= tolerance) groups.join(pieces, p); });
  const floating = boxes
    .map((box, p) => ({ box, p }))
    .filter(({ p }) => groups.find(p) !== groups.find(pieces))
    .map(({ box }) => ({
      name: [...box.names].join(' + '),
      triangles: box.triangles,
      size: [0, 1, 2].map((a) => box.max[a] - box.min[a]),
      at: [0, 1, 2].map((a) => (box.max[a] + box.min[a]) / 2),
      above: box.min[1] - ground,
    }))
    .sort((a, b) => b.triangles - a.triangles);
  return { file: name, parts: pieces, ground, tolerance, floating };
}

const metres = (values) => values.map((v) => v.toFixed(2));

export async function run({ inputs, tolerance, ground, most, json }) {
  const found = inputs.map((input) => floatingIn(input, { tolerance, ground }));
  if (json) console.log(JSON.stringify(found, null, 2));
  else {
    for (const { file, parts, ground: at, tolerance: gap, floating } of found) {
      console.log(`${file}  ${floating.length ? `${floating.length} of ${parts} parts float` : `none of ${parts} parts floats`}  (tolerance ${gap.toFixed(3)} m, ground at y ${at.toFixed(3)})`);
      for (const part of floating.slice(0, most)) console.log(`  ${part.name}  ${part.triangles} triangles  ${metres(part.size).join(' x ')} m  at (${metres(part.at).join(', ')})  ${part.above.toFixed(3)} m above the ground`);
      if (floating.length > most) console.log(`  and ${floating.length - most} more (--most, --json)`);
    }
  }
  return found.some(({ floating }) => floating.length) ? 1 : 0;
}
