import { ShapeUtils, Vector2 } from 'three';

export const Z0 = 0.06;
const TAU = Math.PI * 2;

export const rgb = (hex) => { const h = hex.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };

function outward({ pos, tris }) {
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]].map((i) => pos.slice(i * 3, i * 3 + 3));
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]) < 0) [tris[t + 1], tris[t + 2]] = [tris[t + 2], tris[t + 1]];
  }
  return { pos, tris };
}

function lathe(n, profile, turn = 0, caps = true) {
  const pos = [], rings = [], tris = [];
  for (const [r, y] of profile) {
    const ring = [];
    for (let i = 0; i < (r ? n : 1); i++) {
      const a = turn + (TAU * i) / n;
      ring.push(pos.length / 3);
      pos.push(r * Math.sin(a), y, r * Math.cos(a));
    }
    rings.push(ring);
  }
  const fan = (ring) => { for (let i = 1; i + 1 < ring.length; i++) tris.push(ring[0], ring[i], ring[i + 1]); };
  if (caps) { fan(rings[0]); fan(rings[rings.length - 1]); }
  for (let k = 0; k + 1 < rings.length; k++) {
    const A = rings[k], B = rings[k + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (A.length === 1) tris.push(A[0], B[i], B[j]);
      else if (B.length === 1) tris.push(A[i], A[j], B[0]);
      else tris.push(A[i], A[j], B[j], A[i], B[j], B[i]);
    }
  }
  return outward({ pos, tris });
}

function box() {
  const pos = [];
  for (let i = 0; i < 8; i++) pos.push(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5);
  const tris = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);
  return outward({ pos, tris });
}

const sphereProfile = (h) => Array.from({ length: h + 1 }, (_, k) => [k === 0 || k === h ? 0 : 0.5 * Math.sin((Math.PI * k) / h), -0.5 * Math.cos((Math.PI * k) / h)]);
const domeProfile = (h) => Array.from({ length: h + 1 }, (_, k) => [k === h ? 0 : 0.5 * Math.cos((Math.PI * k) / (2 * h)), 0.5 * Math.sin((Math.PI * k) / (2 * h))]);
const D = Math.SQRT1_2 / 2;
export const UNIT = {
  box: box(),
  stem: lathe(4, [[0.5, -0.5], [0.5, 0.5]], Math.PI / 4),
  cyl: lathe(8, [[0.5, -0.5], [0.5, 0.5]]),
  bigCyl: lathe(10, [[0.5, -0.5], [0.5, 0.5]]),
  bead: lathe(4, sphereProfile(2)),
  ball: lathe(6, sphereProfile(4)),
  sphere: lathe(8, sphereProfile(5)),
  smallDome: lathe(6, domeProfile(2), 0, false),
  dome: lathe(8, domeProfile(3), 0, false),
  column: lathe(12, [[0.5, -0.5], [0.5, 0.5]]),
  greatColumn: lathe(24, [[0.62, -0.5], [0.62, -0.475], [0.5, -0.455], [0.5, 0.44], [0.6, 0.47], [0.66, 0.5]]),
  pyramid: lathe(4, [[0.5, -0.5], [0, 0.5]], Math.PI / 4),
  spike: lathe(7, [[0.5, -0.5], [0, 0.5]]),
  shard: lathe(6, [[0.38, -0.5], [0.5, 0.15], [0, 0.5]]),
  obelisk: lathe(4, [[0.5, -0.5], [0.3, 0.4], [0, 0.5]], Math.PI / 4),
  stack: lathe(10, [[0.5, -0.5], [0.34, 0.42], [0.46, 0.44], [0.46, 0.5]]),
  capsule: lathe(6, [[0, -1], [D, -0.5 - D], [0.5, -0.5], [0.5, 0.5], [D, 0.5 + D], [0, 1]]),
};

function clean(poly) {
  const out = [];
  for (const p of poly) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push(p);
  }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-6) out.pop();
  return out;
}
const signedArea = (P) => { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += P[j][0] * P[i][1] - P[i][0] * P[j][1]; return s / 2; };
const circle = (x, y, r, n = 16) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((TAU * i) / n), y + r * Math.sin((TAU * i) / n)]);

function clip(subject, convex) {
  const s = signedArea(convex) > 0 ? 1 : -1;
  let out = subject;
  for (let i = 0; i < convex.length && out.length; i++) {
    const a = convex[i], b = convex[(i + 1) % convex.length];
    const f = (p) => s * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    const next = [];
    out.forEach((p, j) => {
      const q = out[(j + 1) % out.length], fp = f(p), fq = f(q);
      if (fp >= 0) next.push(p);
      if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    });
    out = next;
  }
  return out;
}

export class Mesh {
  constructor() { this.position = []; this.color = []; this.material = []; this.uv = []; this.mapped = false; this.index = []; this.marks = new Map(); }
  get vertices() { return this.position.length / 3; }
  get triangles() { return this.index.length / 3; }
  vertex(x, y, h, c, uv = null) {
    this.position.push(x, h, y); this.color.push(c[0], c[1], c[2]); this.material.push(c.material || null);
    this.uv.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
    this.mapped ||= Boolean(uv);
    return this.vertices - 1;
  }
  mark(name, values, from) {
    if (!this.marks.has(name)) this.marks.set(name, { size: values.length, runs: [] });
    this.marks.get(name).runs.push([from, this.vertices, values]);
  }
  face(a, b, c, nx, nh, ny) {
    const P = this.position, ax = P[a * 3], ah = P[a * 3 + 1], ay = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uh = P[b * 3 + 1] - ah, uy = P[b * 3 + 2] - ay, vx = P[c * 3] - ax, vh = P[c * 3 + 1] - ah, vy = P[c * 3 + 2] - ay;
    const d = (uh * vy - uy * vh) * nx + (uy * vx - ux * vy) * nh + (ux * vh - uh * vx) * ny;
    if (d >= 0) this.index.push(a, b, c); else this.index.push(a, c, b);
  }
  shape(unit, x, y, h, rot, sx, sy, sz, c) {
    const co = Math.cos(rot), si = Math.sin(rot), base = this.vertices, { pos, tris } = unit;
    for (let i = 0; i < pos.length; i += 3) {
      const vx = pos[i] * sx, vz = pos[i + 2] * sz;
      this.vertex(x + vx * co - vz * si, y + vx * si + vz * co, h + pos[i + 1] * sy, c);
    }
    for (const t of tris) this.index.push(base + t);
  }
  part(frame, unit, lx, ly, lz, sx, sy, sz, c) {
    const rot = frame.rot || 0, co = Math.cos(rot), si = Math.sin(rot);
    this.shape(unit, frame.x + co * lx - si * lz, frame.y + si * lx + co * lz, Z0 + (frame.z || 0) + ly, rot, sx, sy, sz, c);
  }
  slab(outer, holes, h0, h1, c, { top = true, bottom = false, sides = true, sideColor = c } = {}) {
    const rings = [clean(outer), ...holes.map(clean)].filter((r) => r.length >= 3);
    if (!rings.length || Math.abs(signedArea(rings[0])) < 1e-6) return;
    if (sides) {
      rings.forEach((R, k) => {
        const out = (signedArea(R) > 0 ? 1 : -1) * (k ? -1 : 1);
        const lo = R.map(([x, y]) => this.vertex(x, y, h0, sideColor)), hi = R.map(([x, y]) => this.vertex(x, y, h1, sideColor));
        R.forEach((p, i) => {
          const j = (i + 1) % R.length, q = R[j], nx = (q[1] - p[1]) * out, ny = -(q[0] - p[0]) * out;
          this.face(lo[i], lo[j], hi[j], nx, 0, ny); this.face(lo[i], hi[j], hi[i], nx, 0, ny);
        });
      });
    }
    if (!top && !bottom) return;
    const tris = ShapeUtils.triangulateShape(rings[0].map(([x, y]) => new Vector2(x, y)), rings.slice(1).map((R) => R.map(([x, y]) => new Vector2(x, y))));
    const flat = rings.flat();
    for (const [h, dir] of [[h1, top ? 1 : 0], [h0, bottom ? -1 : 0]]) {
      if (!dir) continue;
      const ids = flat.map(([x, y]) => this.vertex(x, y, h, c));
      for (const [a, b, d] of tris) this.face(ids[a], ids[b], ids[d], 0, dir, 0);
    }
  }
  cap(poly, h, c, holes = []) { this.slab(poly, holes, h, h, c, { sides: false }); }
  patch(convex, h, c, within) {
    const P = within ? clip(within, convex) : convex;
    if (P.length >= 3) this.cap(P, h, c);
  }
  disc(x, y, r, h, c, within) { this.patch(circle(x, y, r), h, c, within); }
  ribbon(pts, w, h, c, within, round = true) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay);
      if (L < 1e-6) continue;
      const nx = (-(by - ay) / L) * (w / 2), ny = ((bx - ax) / L) * (w / 2);
      this.patch([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]], h, c, within);
    }
    if (round) for (const [x, y] of pts) this.disc(x, y, w / 2, h, c, within);
  }
  pack() {
    const byMaterial = new Map();
    for (let t = 0; t < this.index.length; t += 3) {
      const name = this.material[this.index[t]];
      if (!byMaterial.has(name)) byMaterial.set(name, []);
      byMaterial.get(name).push(this.index[t], this.index[t + 1], this.index[t + 2]);
    }
    const names = [...byMaterial.keys()].sort((a, b) => (a === null ? -1 : b === null ? 1 : a.localeCompare(b)));
    const index = new Uint32Array(this.index.length), materials = [];
    let at = 0;
    for (const name of names) {
      const list = byMaterial.get(name);
      index.set(list, at);
      materials.push({ material: name, first: at / 3, triangles: list.length / 3 });
      at += list.length;
    }
    return { position: new Float32Array(this.position), color: new Uint8Array(this.color), index, materials, ...(this.mapped && { uv: new Float32Array(this.uv) }), ...(this.marks.size && { facts: this.packedMarks() }) };
  }
  packedMarks() {
    return [...this.marks].map(([name, { size, runs }]) => {
      const values = new Float32Array(this.vertices * size);
      for (const [from, to, value] of runs) for (let v = from; v < to; v++) values.set(value, v * size);
      return { name, size, values };
    });
  }
}

const LAYERS = ['floor', 'ground', 'solid', 'glass', 'panes', 'clear', 'windows', 'water', 'crowd', 'standIn', 'standInWater'];
export const newLayers = () => Object.fromEntries(LAYERS.map((k) => [k, new Mesh()]));
export const packLayers = (layers) => LAYERS.filter((k) => layers[k].triangles).map((kind) => ({ kind, ...layers[kind].pack() }));

