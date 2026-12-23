import { Mesh } from './mesh.js';
import { TAU, lerp } from './space.js';
import { BACK, girths, travelled } from './unroll.js';

const DETAIL = [1, 0.6, 0.35];
const SPLINE = 10;

function smoothed(profile) {
  const n = profile.length, get = (i) => profile[Math.max(0, Math.min(n - 1, i))], out = [];
  for (let i = 0; i < n - 1; i++) {
    const [p0, p1, p2, p3] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    for (let s = 0; s < SPLINE; s++) {
      const t = s / SPLINE, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(profile[n - 1]);
  return out;
}

function resampled(line, cell) {
  const lengths = [0];
  for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = lengths[lengths.length - 1], rows = Math.max(2, Math.ceil(total / cell)), out = [];
  let j = 0;
  for (let k = 0; k <= rows; k++) {
    const want = (k / rows) * total;
    while (j < line.length - 2 && lengths[j + 1] < want) j++;
    const t = (want - lengths[j]) / (lengths[j + 1] - lengths[j] || 1), [r, y] = lerp([...line[j], 0], [...line[j + 1], 0], t);
    const d = [line[j + 1][0] - line[j][0], line[j + 1][1] - line[j][1]], l = Math.hypot(...d) || 1;
    out.push({ r, y, n: [d[1] / l, -d[0] / l] });
  }
  return out;
}

const segmentDistance = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
};

const SHAPES = {
  flower: ([x, y, radius, petals = 9, turn = 0], p) => {
    const dx = p[0] - x, dy = p[1] - y, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx) + turn;
    const edge = radius * (0.8 + 0.2 * Math.abs(Math.cos((petals * a) / 2)));
    const ring = radius * 0.6 * (0.85 + 0.15 * Math.abs(Math.cos((petals * a) / 2 + 1))), width = radius * 0.06;
    const phase = ((((petals * a) / 2) % Math.PI) + Math.PI) % Math.PI, split = d > radius * 0.3 && d < radius * 0.86 ? (Math.abs(phase - Math.PI / 2) * 2 * d) / petals : Infinity;
    const nearest = Math.min(Math.abs(d - ring), Math.abs(d - radius * 0.3), split);
    return { fill: edge - d, line: width - nearest };
  },
  leaf: ([x, y, length, width, degrees], p) => {
    const a = (degrees * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), dx = p[0] - x, dy = p[1] - y;
    const t = dx * c + dy * s, across = -dx * s + dy * c, u = t / length;
    if (u <= 0 || u >= 1) return { fill: -Math.min(Math.hypot(dx, dy), Math.hypot(dx - c * length, dy - s * length)) };
    const half = (width / 2) * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.85), rib = width * 0.05;
    return { fill: half - Math.abs(across), line: u > 0.12 && u < 0.8 ? rib - Math.abs(across) : -1 };
  },
  stem: ([points, width], p) => {
    let d = Infinity;
    for (let i = 0; i + 1 < points.length; i++) d = Math.min(d, segmentDistance(p, points[i], points[i + 1]));
    return { fill: width / 2 - d };
  },
  band: ([from, to], p) => ({ fill: (to - from) / 2 - Math.abs(p[1] - (from + to) / 2) }),
  dot: ([x, y, radius], p) => ({ fill: radius - Math.hypot(p[0] - x, p[1] - y) }),
};

function fieldOf(motifs) {
  const shapes = motifs.map((entry) => {
    const [kind, value] = Object.entries(entry)[0];
    if (!SHAPES[kind]) throw new Error(`painted motif ${kind} is not one of ${Object.keys(SHAPES).join(', ')}`);
    return (p) => SHAPES[kind](value, p);
  });
  return (p) => {
    let fill = -Infinity, line = -Infinity;
    for (const shape of shapes) {
      const made = shape(p);
      fill = Math.max(fill, made.fill);
      if (made.fill > 0 && made.line !== undefined) line = Math.max(line, made.line);
    }
    return line > 0 ? Math.min(fill, -line) : fill;
  };
}

function cut(polygon, level) {
  const above = [], below = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length], va = a.v - level, vb = b.v - level;
    (va >= 0 ? above : below).push(a);
    if ((va >= 0) !== (vb >= 0)) {
      const t = va / (va - vb), point = { s: a.s + (b.s - a.s) * t, a: a.a + (b.a - a.a) * t, v: level };
      above.push(point); below.push(point);
    }
  });
  return [above, below];
}

export function painted({ profile, material, paint, motifs = [], repeat = 3, cell = 0.01, turn = 90 }, q) {
  const mesh = new Mesh(), size = cell / DETAIL[q], rows = resampled(smoothed(profile), size);
  const widest = Math.max(...rows.map((row) => row.r)), around = Math.max(12, Math.ceil((TAU * widest) / size));
  const field = fieldOf(motifs), phase = (turn * Math.PI) / 180 - Math.PI / repeat;
  const sample = (k, i) => {
    const row = rows[i], a = phase + (k / around) * TAU, u = ((k / around) * repeat) % 1, width = (TAU * row.r) / repeat;
    const x = (u - 0.5) * width;
    return Math.max(field([x, row.y]), field([x - width, row.y]), field([x + width, row.y]));
  };
  const values = rows.map((_, i) => Array.from({ length: around + 1 }, (_, k) => (k === around ? null : sample(k, i))));
  values.forEach((row) => { row[around] = row[0]; });
  const down = travelled(rows.map(({ r, y }) => [r, y])), girth = girths(rows.map(({ r }) => r), down), seam = Math.round(((BACK - phase) / TAU) * around);
  const unrolled = ({ s, a }, k) => {
    const i = Math.min(rows.length - 2, Math.floor(s)), [along, r] = lerp([down[i], girth[i], 0], [down[i + 1], girth[i + 1], 0], s - i);
    return [along, r * TAU * (((((k - seam) % around) + around) % around + a - k) / around - 0.5)];
  };
  const surface = ({ s, a }) => {
    const i = Math.min(rows.length - 2, Math.floor(s)), t = s - i, r = rows[i].r + (rows[i + 1].r - rows[i].r) * t, y = rows[i].y + (rows[i + 1].y - rows[i].y) * t;
    const n = lerp([...rows[i].n, 0], [...rows[i + 1].n, 0], t), angle = phase + (a / around) * TAU, l = Math.hypot(n[0], n[1]) || 1;
    return { p: [r * Math.cos(angle), y, r * Math.sin(angle)], n: [(n[0] / l) * Math.cos(angle), n[1] / l, (n[0] / l) * Math.sin(angle)] };
  };
  const emit = (polygon, m, column) => {
    if (polygon.length < 3) return;
    const ids = polygon.map((point) => { const { p, n } = surface(point); return mesh.vert(m, p, n, [p[1], p[0], p[2]], unrolled(point, column)); });
    for (let k = 1; k + 1 < ids.length; k++) mesh.tri(m, ids[0], ids[k], ids[k + 1]);
  };
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let k = 0; k < around; k++) {
      const corner = (di, dk) => ({ s: i + di, a: k + dk, v: values[i + di][k + dk] });
      for (const triangle of [[corner(0, 0), corner(1, 0), corner(1, 1)], [corner(0, 0), corner(1, 1), corner(0, 1)]]) {
        const [blue, white] = cut(triangle, 0);
        emit(blue, paint, k);
        emit(white, material, k);
      }
    }
  }
  return mesh;
}
