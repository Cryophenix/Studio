const MATERIALS = ['gilt', 'iron', 'blue', 'wax', 'flame', 'glass'];

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const UP = [0, 1, 0];

const mT = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const mS = (x, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const mBasis = (x, y, z, t) => [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, t[0], t[1], t[2], 1];
function mMul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
const M = (...ms) => ms.reduce(mMul);
const apply = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

export class Geo {
  constructor() { this.parts = {}; }
  part(m) { return (this.parts[m] ??= { pos: [], nrm: [], idx: [] }); }
  vert(m, p, n) {
    const q = this.part(m);
    q.pos.push(p[0], p[1], p[2]);
    q.nrm.push(n[0], n[1], n[2]);
    return q.pos.length / 3 - 1;
  }
  tri(m, a, b, c) {
    const q = this.part(m), P = q.pos, N = q.nrm;
    const pa = [P[3 * a], P[3 * a + 1], P[3 * a + 2]], pb = [P[3 * b], P[3 * b + 1], P[3 * b + 2]], pc = [P[3 * c], P[3 * c + 1], P[3 * c + 2]];
    const f = cross(sub(pb, pa), sub(pc, pa));
    if (len(f) < 1e-12) return;
    const ns = [N[3 * a] + N[3 * b] + N[3 * c], N[3 * a + 1] + N[3 * b + 1] + N[3 * c + 1], N[3 * a + 2] + N[3 * b + 2] + N[3 * c + 2]];
    if (dot(f, ns) < 0) q.idx.push(a, c, b); else q.idx.push(a, b, c);
  }
  grid(m, P, N) {
    const ids = P.map((row, i) => row.map((p, j) => this.vert(m, p, N[i][j])));
    for (let i = 0; i < ids.length - 1; i++) {
      for (let j = 0; j < ids[i].length - 1; j++) {
        this.tri(m, ids[i][j], ids[i + 1][j], ids[i + 1][j + 1]);
        this.tri(m, ids[i][j], ids[i + 1][j + 1], ids[i][j + 1]);
      }
    }
  }
  fan(m, pts, n) {
    if (pts.length === 3) { const ids = pts.map((p) => this.vert(m, p, n)); this.tri(m, ...ids); return; }
    if (pts.length === 4) { this.quad(m, ...pts, n); return; }
    const c = mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length);
    const ci = this.vert(m, c, n);
    const ids = pts.map((p) => this.vert(m, p, n));
    for (let k = 0; k < ids.length; k++) this.tri(m, ci, ids[k], ids[(k + 1) % ids.length]);
  }
  quad(m, a, b, c, d, n) {
    const ids = [a, b, c, d].map((p) => this.vert(m, p, n));
    this.tri(m, ids[0], ids[1], ids[2]);
    this.tri(m, ids[0], ids[2], ids[3]);
  }
  add(g, X) {
    const a = [X[0], X[1], X[2]], b = [X[4], X[5], X[6]], c = [X[8], X[9], X[10]];
    const ca = cross(b, c), cb = cross(c, a), cc = cross(a, b), det = dot(a, ca);
    for (const [m, s] of Object.entries(g.parts)) {
      const q = this.part(m), base = q.pos.length / 3;
      for (let i = 0; i < s.pos.length; i += 3) {
        q.pos.push(...apply(X, [s.pos[i], s.pos[i + 1], s.pos[i + 2]]));
        const n = norm(add(add(mul(ca, s.nrm[i]), mul(cb, s.nrm[i + 1])), mul(cc, s.nrm[i + 2])));
        q.nrm.push(...(det < 0 ? mul(n, -1) : n));
      }
      for (let t = 0; t < s.idx.length; t += 3) {
        if (det < 0) q.idx.push(s.idx[t] + base, s.idx[t + 2] + base, s.idx[t + 1] + base);
        else q.idx.push(s.idx[t] + base, s.idx[t + 1] + base, s.idx[t + 2] + base);
      }
    }
    return this;
  }
  triangles() { return Object.values(this.parts).reduce((n, s) => n + s.idx.length / 3, 0); }
  finish(reach = 0, order = MATERIALS, finer = null) {
    const mats = order.filter((m) => this.parts[m] && this.parts[m].idx.length);
    let nv = 0, ni = 0;
    for (const m of mats) { nv += this.parts[m].pos.length; ni += this.parts[m].idx.length; }
    const position = new Float32Array(nv), normal = new Float32Array(nv), index = new Uint32Array(ni), groups = [];
    let ov = 0, oi = 0;
    for (const m of mats) {
      const s = this.parts[m];
      position.set(s.pos, ov);
      normal.set(s.nrm, ov);
      for (let k = 0; k < s.idx.length; k++) index[oi + k] = s.idx[k] + ov / 3;
      groups.push({ material: m, start: oi, count: s.idx.length });
      ov += s.pos.length;
      oi += s.idx.length;
    }
    const bmin = [Infinity, Infinity, Infinity], bmax = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < position.length; i += 3) for (let k = 0; k < 3; k++) { bmin[k] = Math.min(bmin[k], position[i + k]); bmax[k] = Math.max(bmax[k], position[i + k]); }
    return occludedWhenAsked({ position, normal, index, groups, triangles: ni / 3, bounds: { min: bmin, max: bmax } }, () => (finer ? carriedOcclusion(position, normal, index, groups, finer, reach) : bakeOcclusion(position, normal, index, groups, reach)));
  }
}

export function occludedWhenAsked(level, compute) {
  let bare = null, own = null;
  Object.defineProperty(level, 'bare', { get: () => (bare ??= compute()) });
  return Object.defineProperty(level, 'occlusion', { enumerable: true, configurable: true, get: () => own ?? level.bare, set: (values) => { own = values; } });
}

export function reoccluded(level, change) {
  const before = Object.getOwnPropertyDescriptor(level, 'occlusion').get;
  let own = null;
  const changed = () => {
    const occlusion = Float32Array.from(before());
    change(level, occlusion);
    return occlusion;
  };
  return Object.defineProperty(level, 'occlusion', { enumerable: true, configurable: true, get: () => (own ??= changed()), set: (values) => { own = values; } });
}

const AO_RAYS = (() => {
  const n = 16, out = [];
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n), a = i * 2.399963;
    out.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]);
  }
  return out;
})();

function gridOf(clouds, R) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], at = (v) => Math.floor(v / R);
  for (const P of clouds) for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { const c = at(P[i + k]); lo[k] = Math.min(lo[k], c); hi[k] = Math.max(hi[k], c); }
  const origin = lo.map((c) => c - GRID_MARGIN), nx = hi[0] - lo[0] + 2 * GRID_MARGIN + 1, ny = hi[1] - lo[1] + 2 * GRID_MARGIN + 1;
  return { at, key: (x, y, z) => x - origin[0] + nx * (y - origin[1] + ny * (z - origin[2])) };
}

const GRID_MARGIN = 4;
const CULL_SLACK = 1e-6;
const UNSHADED = new Set(['glass', 'flame']);

export function bakeOcclusion(P, N, I, groups, R) {
  const occ = new Float32Array(P.length / 3).fill(1);
  if (!R || !P.length) return occ;
  const blockers = [], receivers = new Set();
  for (const gr of groups) {
    if (UNSHADED.has(gr.material)) continue;
    for (let t = gr.start; t < gr.start + gr.count; t += 3) {
      blockers.push(t);
      receivers.add(I[t]); receivers.add(I[t + 1]); receivers.add(I[t + 2]);
    }
  }
  const cells = new Map(), { at: ci, key } = gridOf([P], R);
  for (const t of blockers) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) { const v = P[3 * I[t + j] + k]; lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }
    for (let x = ci(lo[0]); x <= ci(hi[0]); x++) for (let y = ci(lo[1]); y <= ci(hi[1]); y++) for (let z = ci(lo[2]); z <= ci(hi[2]); z++) {
      const kk = key(x, y, z);
      let c = cells.get(kk);
      if (!c) cells.set(kk, (c = []));
      c.push(t);
    }
  }
  const nt = I.length / 3, E = new Float64Array(nt * 9), B = new Float64Array(nt * 6);
  for (const t of blockers) {
    const i0 = 3 * I[t], i1 = 3 * I[t + 1], i2 = 3 * I[t + 2], e = (t / 3) * 9, b = (t / 3) * 6;
    E[e] = P[i0]; E[e + 1] = P[i0 + 1]; E[e + 2] = P[i0 + 2];
    E[e + 3] = P[i1] - P[i0]; E[e + 4] = P[i1 + 1] - P[i0 + 1]; E[e + 5] = P[i1 + 2] - P[i0 + 2];
    E[e + 6] = P[i2] - P[i0]; E[e + 7] = P[i2 + 1] - P[i0 + 1]; E[e + 8] = P[i2 + 2] - P[i0 + 2];
    for (let k = 0; k < 3; k++) { B[b + k] = Math.min(P[i0 + k], P[i1 + k], P[i2 + k]); B[b + 3 + k] = Math.max(P[i0 + k], P[i1 + k], P[i2 + k]); }
  }
  const behind = -R * CULL_SLACK, farthest = (R * (1 + CULL_SLACK)) ** 2;
  const stamp = new Int32Array(nt).fill(-1);
  const eps = R * 0.004;
  const cand = new Int32Array(nt), known = new Map(), rays = AO_RAYS.length, X = new Float64Array(rays), Y = new Float64Array(rays), Z = new Float64Array(rays), nearest = new Float64Array(rays);
  const homes = new Map(), twins = [];
  for (const v of receivers) {
    const place = `${P[3 * v]},${P[3 * v + 1]},${P[3 * v + 2]},${N[3 * v]},${N[3 * v + 1]},${N[3 * v + 2]}`, same = known.get(place);
    if (same !== undefined) {
      twins.push(v, same);
      continue;
    }
    known.set(place, v);
    const at = [0, 1, 2].map((k) => ci(P[3 * v + k] + N[3 * v + k] * eps)), home = key(...at);
    if (!homes.has(home)) homes.set(home, { at, held: [] });
    homes.get(home).held.push(v);
  }
  let round = 0;
  for (const { at: [cx, cy, cz], held } of homes.values()) {
    const around = [];
    round++;
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) for (const t of cells.get(key(x, y, z)) ?? []) {
      if (stamp[t / 3] === round) continue;
      stamp[t / 3] = round;
      around.push(t / 3);
    }
    for (const v of held) shadeAt(v, around);
  }
  for (let i = 0; i < twins.length; i += 2) occ[twins[i]] = occ[twins[i + 1]];
  return occ;

  function shadeAt(v, around) {
    const nx = N[3 * v], ny = N[3 * v + 1], nz = N[3 * v + 2], ox = P[3 * v] + nx * eps, oy = P[3 * v + 1] + ny * eps, oz = P[3 * v + 2] + nz * eps;
    let nc = 0;
    for (let i = 0; i < around.length; i++) {
      const e = around[i] * 9, b = around[i] * 6, x0 = B[b] - ox, x1 = ox - B[b + 3], y0 = B[b + 1] - oy, y1 = oy - B[b + 4], z0 = B[b + 2] - oz, z1 = oz - B[b + 5];
      const gx = x0 > 0 ? x0 : x1 > 0 ? x1 : 0, gy = y0 > 0 ? y0 : y1 > 0 ? y1 : 0, gz = z0 > 0 ? z0 : z1 > 0 ? z1 : 0;
      if (gx * gx + gy * gy + gz * gz > farthest) continue;
      const d0 = (E[e] - ox) * nx + (E[e + 1] - oy) * ny + (E[e + 2] - oz) * nz;
      if (d0 < behind && d0 + E[e + 3] * nx + E[e + 4] * ny + E[e + 5] * nz < behind && d0 + E[e + 6] * nx + E[e + 7] * ny + E[e + 8] * nz < behind) continue;
      cand[nc++] = e;
    }
    const u = norm(Math.abs(ny) < 0.9 ? cross([nx, ny, nz], UP) : cross([nx, ny, nz], [1, 0, 0])), w = cross([nx, ny, nz], u);
    for (let k = 0; k < rays; k++) {
      const [a, b, c] = AO_RAYS[k];
      X[k] = u[0] * a + w[0] * b + nx * c;
      Y[k] = u[1] * a + w[1] * b + ny * c;
      Z[k] = u[2] * a + w[2] * b + nz * c;
      nearest[k] = R;
    }
    for (let j = 0; j < nc; j++) {
      const e = cand[j], e1x = E[e + 3], e1y = E[e + 4], e1z = E[e + 5], e2x = E[e + 6], e2y = E[e + 7], e2z = E[e + 8], sx = ox - E[e], sy = oy - E[e + 1], sz = oz - E[e + 2];
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, far = e2x * qx + e2y * qy + e2z * qz, side = far < 0 ? -1 : 1, reached = far * side;
      const gx = (e2y * e1z - e2z * e1y) * side, gy = (e2z * e1x - e2x * e1z) * side, gz = (e2x * e1y - e2y * e1x) * side;
      const px = (e2y * sz - e2z * sy) * side, py = (e2z * sx - e2x * sz) * side, pz = (e2x * sy - e2y * sx) * side;
      const rx = qx * side, ry = qy * side, rz = qz * side;
      for (let k = 0; k < rays; k++) {
        const dx = X[k], dy = Y[k], dz = Z[k], det = dx * gx + dy * gy + dz * gz;
        if (det < 1e-14 || reached >= nearest[k] * det || reached <= eps * det) continue;
        const bu = dx * px + dy * py + dz * pz;
        if (bu < 0) continue;
        const bv = dx * rx + dy * ry + dz * rz;
        if (bv >= 0 && bu + bv <= det) nearest[k] = reached / det;
      }
    }
    let shade = 0;
    for (let k = 0; k < rays; k++) shade += 1 - nearest[k] / R;
    occ[v] = 1 - shade / rays;
  }
}

const SAME_SIDE = 0.5;
const SEARCH_RINGS = 3;

function materialOfVertex(I, groups, count, names) {
  const out = new Int32Array(count).fill(-1);
  for (const { material, start, count: n } of groups) {
    const m = names.indexOf(material);
    for (let k = start; k < start + n; k++) out[I[k]] = m;
  }
  return out;
}

export function carriedOcclusion(P, N, I, groups, finer, R) {
  const occ = new Float32Array(P.length / 3).fill(1);
  if (!R || !P.length) return occ;
  const FP = finer.position, FN = finer.normal, names = [...new Set([...finer.groups, ...groups].map((g) => g.material))];
  const fineMaterial = materialOfVertex(finer.index, finer.groups, FP.length / 3, names), ownMaterial = materialOfVertex(I, groups, P.length / 3, names);
  const cells = new Map(), { at, key } = gridOf([FP, P], R);
  for (let v = 0; v < fineMaterial.length; v++) {
    if (fineMaterial[v] < 0) continue;
    const kk = key(at(FP[3 * v]), at(FP[3 * v + 1]), at(FP[3 * v + 2]));
    let c = cells.get(kk);
    if (!c) cells.set(kk, (c = []));
    c.push(v);
  }
  for (let v = 0; v < ownMaterial.length; v++) {
    const m = ownMaterial[v];
    if (m < 0) continue;
    const px = P[3 * v], py = P[3 * v + 1], pz = P[3 * v + 2], nx = N[3 * v], ny = N[3 * v + 1], nz = N[3 * v + 2];
    const cx = at(px), cy = at(py), cz = at(pz);
    let facing = -1, facingAt = Infinity, any = -1, anyAt = Infinity;
    for (let ring = 1; ring <= SEARCH_RINGS && any < 0; ring++) {
      for (let x = cx - ring; x <= cx + ring; x++) for (let y = cy - ring; y <= cy + ring; y++) for (let z = cz - ring; z <= cz + ring; z++) {
        const c = cells.get(key(x, y, z));
        if (c) for (const f of c) {
          if (fineMaterial[f] !== m) continue;
          const dx = FP[3 * f] - px, dy = FP[3 * f + 1] - py, dz = FP[3 * f + 2] - pz, d = dx * dx + dy * dy + dz * dz;
          if (d < anyAt) { anyAt = d; any = f; }
          if (d < facingAt && FN[3 * f] * nx + FN[3 * f + 1] * ny + FN[3 * f + 2] * nz >= SAME_SIDE) { facingAt = d; facing = f; }
        }
      }
    }
    if (any >= 0) occ[v] = finer.bare[facing >= 0 ? facing : any];
  }
  return occ;
}

function arc(cx, cy, r, a0, a1, n = 8) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = (a0 + ((a1 - a0) * i) / n) * DEG; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
}
function ell(cx, cy, rx, ry, a0, a1, n = 8) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = (a0 + ((a1 - a0) * i) / n) * DEG; out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
  return out;
}
function bez(p0, p1, p2, p3, n = 8) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = 1 - t;
    out.push(p0.map((_, k) => s * s * s * p0[k] + 3 * s * s * t * p1[k] + 3 * s * t * t * p2[k] + t * t * t * p3[k]));
  }
  return out;
}
function cat(...lists) {
  const out = [];
  for (const l of lists) for (const p of l) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) > 1e-7) out.push(p);
  }
  return out;
}

function simplify(pts, tol) {
  if (pts.length <= 2 || tol <= 0) return pts;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
    let best = -1, bd = 0;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs((pts[k][0] - ax) * dy - (pts[k][1] - ay) * dx) / l;
      if (d > bd) { bd = d; best = k; }
    }
    if (bd > tol) { keep[best] = true; stack.push([i, best], [best, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

function splitRuns(pts, crease) {
  const runs = [];
  let cur = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    cur.push(pts[i]);
    if (i < pts.length - 1) {
      const a = [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]], b = [pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]];
      const c = (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) || 1);
      if (c < Math.cos(crease)) { runs.push(cur); cur = [pts[i]]; }
    }
  }
  runs.push(cur);
  return runs.filter((r) => r.length > 1);
}

function runNormals(pts) {
  const seg = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dr = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dr, dy) || 1;
    seg.push([dy / l, -dr / l]);
  }
  return pts.map((_, i) => {
    const a = seg[Math.max(0, i - 1)], b = seg[Math.min(seg.length - 1, i)];
    const n = [a[0] + b[0], a[1] + b[1]], l = Math.hypot(...n) || 1;
    return [n[0] / l, n[1] / l];
  });
}

function regular(n, rot = 0) {
  const en = [];
  for (let k = 0; k < n; k++) en.push([Math.cos(rot + (k * TAU) / n), Math.sin(rot + (k * TAU) / n)]);
  return { pts: en.map(() => [0, 0]), en, reg: true };
}
function polyOl(pts) {
  const K = pts.length;
  const c = pts.reduce((s, p) => [s[0] + p[0] / K, s[1] + p[1] / K], [0, 0]);
  const en = pts.map((p, k) => {
    const b = pts[(k + 1) % K], dx = b[0] - p[0], dz = b[1] - p[1], l = Math.hypot(dx, dz);
    let n = [dz / l, -dx / l];
    const mx = (p[0] + b[0]) / 2 - c[0], mz = (p[1] + b[1]) / 2 - c[1];
    if (n[0] * mx + n[1] * mz < 0) n = [-n[0], -n[1]];
    return n;
  });
  return { pts, en };
}
function rectOl(hx, hz, ch = 0) {
  if (ch <= 0) return polyOl([[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]]);
  return polyOl([[-hx + ch, -hz], [hx - ch, -hz], [hx, -hz + ch], [hx, hz - ch], [hx - ch, hz], [-hx + ch, hz], [-hx, hz - ch], [-hx, -hz + ch]]);
}

const TOL = [0.0005, 0.0018, 0.006];

function sweep(g, mat, ol, prof, { smooth = false, q = 0, k = 1, crease = 0.7, caps = false, X = null } = {}) {
  const tg = X ? new Geo() : g;
  const K = ol.pts.length;
  const miter = ol.pts.map((_, i) => {
    const n1 = ol.en[(i - 1 + K) % K], n2 = ol.en[i], s = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    return [(n1[0] + n2[0]) / s, (n1[1] + n2[1]) / s];
  });
  const at = (i, d, y) => {
    let m = miter[i];
    if (smooth && ol.reg) { const l = Math.hypot(...m); m = [m[0] / l, m[1] / l]; }
    return [ol.pts[i][0] + m[0] * d, y, ol.pts[i][1] + m[1] * d];
  };
  const p = simplify(prof, TOL[q] * k);
  for (const r of splitRuns(p, crease)) {
    const nn = runNormals(r);
    if (smooth) {
      const P = [], N = [];
      r.forEach(([d, y], a) => {
        const prow = [], nrow = [];
        for (let i = 0; i <= K; i++) {
          const ii = i % K, md = norm([miter[ii][0], 0, miter[ii][1]]);
          prow.push(at(ii, d, y));
          nrow.push(norm([md[0] * nn[a][0], nn[a][1], md[2] * nn[a][0]]));
        }
        P.push(prow); N.push(nrow);
      });
      tg.grid(mat, P, N);
    } else {
      for (let i = 0; i < K; i++) {
        const i1 = (i + 1) % K, e = ol.en[i];
        const P = r.map(([d, y]) => [at(i, d, y), at(i1, d, y)]);
        const N = nn.map(([nr, ny]) => { const n = norm([e[0] * nr, ny, e[1] * nr]); return [n, n]; });
        tg.grid(mat, P, N);
      }
    }
  }
  if (caps) {
    const [d0, y0] = p[0], [d1, y1] = p[p.length - 1];
    tg.fan(mat, ol.pts.map((_, i) => at(i, d0, y0)), [0, -1, 0]);
    tg.fan(mat, ol.pts.map((_, i) => at(i, d1, y1)), [0, 1, 0]);
  }
  if (X) g.add(tg, X);
}

function seqSweep(g, ol, parts, opts) {
  for (let i = 0; i < parts.length; i++) {
    const [mat, pts] = parts[i];
    const prev = i > 0 ? parts[i - 1][1] : null;
    const full = prev ? cat([prev[prev.length - 1]], pts) : pts;
    sweep(g, mat, ol, full, opts);
  }
}

const revolve = (g, mat, prof, segs, opts = {}) => sweep(g, mat, regular(segs, opts.rot || 0), prof, { smooth: true, ...opts });

function bar(g, mat, a, b, w, d, { side = UP, ch = 0, caps = true } = {}) {
  const y = norm(sub(b, a)), L = len(sub(b, a));
  let x = sub(side, mul(y, dot(side, y)));
  if (len(x) < 1e-6) x = Math.abs(y[0]) < 0.9 ? sub([1, 0, 0], mul(y, y[0])) : sub([0, 0, 1], mul(y, y[2]));
  x = norm(x);
  const z = cross(x, y);
  sweep(g, mat, rectOl(w / 2, d / 2, ch), [[0, 0], [0, L]], { caps, X: mBasis(x, y, z, a) });
}

function block(g, mat, cx, cz, y0, y1, hx, hz, ch = 0) {
  sweep(g, mat, rectOl(hx, hz, ch), [[0, y0], [0, y1]], { caps: true, X: mT(cx, 0, cz) });
}

function rotAxis(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}

function tube(g, mat, path, rad, sides, { closed = false, caps = true, hint = null, rot = 0 } = {}) {
  const n = path.length;
  const T = path.map((_, i) => {
    const a = closed ? path[(i - 1 + n) % n] : path[Math.max(0, i - 1)];
    const b = closed ? path[(i + 1) % n] : path[Math.min(n - 1, i + 1)];
    return norm(sub(b, a));
  });
  let n0 = hint ? sub(hint, mul(T[0], dot(hint, T[0]))) : (Math.abs(T[0][1]) < 0.9 ? sub(UP, mul(T[0], T[0][1])) : sub([1, 0, 0], mul(T[0], T[0][0])));
  n0 = rotAxis(norm(n0), T[0], rot);
  const Ns = [n0];
  for (let i = 1; i < n; i++) Ns.push(norm(sub(Ns[i - 1], mul(T[i], dot(Ns[i - 1], T[i])))));
  if (closed) {
    const back = norm(sub(Ns[n - 1], mul(T[0], dot(Ns[n - 1], T[0]))));
    let ang = Math.atan2(dot(cross(back, n0), T[0]), dot(back, n0));
    for (let i = 0; i < n; i++) Ns[i] = rotAxis(Ns[i], T[i], (ang * i) / n);
  }
  const rows = closed ? n + 1 : n;
  const P = [], N = [];
  for (let r = 0; r < rows; r++) {
    const i = r % n, Bv = cross(T[i], Ns[i]);
    const rr = typeof rad === 'function' ? rad(i / (n - 1)) : rad;
    const [rx, ry] = Array.isArray(rr) ? rr : [rr, rr];
    const prow = [], nrow = [];
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU, c = Math.cos(a), s = Math.sin(a);
      prow.push(add(path[i], add(mul(Ns[i], c * rx), mul(Bv, s * ry))));
      nrow.push(norm(add(mul(Ns[i], c / Math.max(rx, 1e-6)), mul(Bv, s / Math.max(ry, 1e-6)))));
    }
    P.push(prow); N.push(nrow);
  }
  g.grid(mat, P, N);
  if (!closed && caps) {
    g.fan(mat, P[0].slice(0, sides), mul(T[0], -1));
    g.fan(mat, P[rows - 1].slice(0, sides), T[n - 1]);
  }
}

function pane(g, a, b, c, d) {
  const n = norm(cross(sub(b, a), sub(d, a)));
  g.quad('glass', a, b, c, d, n);
}

function sideFrame(n, rot, k) {
  const phi = rot + (k * TAU) / n;
  return { nrm: [Math.cos(phi), 0, Math.sin(phi)], tan: [-Math.sin(phi), 0, Math.cos(phi)] };
}
function cornerDir(n, rot, k) {
  const th = rot + ((k - 0.5) * TAU) / n;
  return [Math.cos(th), 0, Math.sin(th)];
}

const flameProfile = [[0, 0], [0.55, 0.03], [0.92, 0.12], [1, 0.24], [0.86, 0.42], [0.56, 0.62], [0.22, 0.84], [0, 1]];

function flame(g, q, x, y, z, h, r) {
  const segs = [6, 5, 3][q];
  const prof = (q === 2 ? [[0, 0], [1, 0.25], [0, 1]] : q === 1 ? [[0, 0], [0.92, 0.12], [0.9, 0.38], [0.4, 0.72], [0, 1]] : flameProfile).map(([a, b]) => [a * r, b * h]);
  revolve(g, 'flame', prof, segs, { X: mT(x, y, z), crease: 3 });
}

function candleUnit(g, q, x, y, z, { k = 1, stem = 0, candle = 0.06, flameH = 0.05, segs: sg = [8, 6, 4] } = {}) {
  const segs = sg[q];
  const ug = new Geo();
  let yb = 0;
  if (stem > 0 && q < 2) {
    revolve(ug, 'gilt', q === 0
      ? [[0.026, 0], [0.026, 0.003], [0.016, 0.008], [0.007, 0.012], [0.006, stem - 0.005], [0.0095, stem - 0.0035], [0.0095, stem - 0.0015], [0.006, stem]]
      : [[0.024, 0], [0.01, 0.01], [0.006, stem]], segs, { q, k: 0 });
    yb = stem;
  } else if (stem > 0) {
    revolve(ug, 'gilt', [[0.024, 0], [0.006, 0.012], [0.006, stem]], segs, { q, k: 0 });
    yb = stem;
  }
  const yc = yb + 0.022;
  if (q < 2) {
    revolve(ug, 'gilt', q === 0
      ? [[0.006, yb], [0.022, yb + 0.004], [0.03, yb + 0.009], [0.027, yb + 0.0105], [0.016, yb + 0.008], [0.0155, yb + 0.02], [0.0128, yb + 0.022]]
      : [[0.006, yb], [0.03, yb + 0.009], [0.016, yb + 0.009], [0.0128, yb + 0.022]], segs, { q, k: 0, crease: 1.2 });
  } else if (stem > 0) {
    revolve(ug, 'gilt', [[0.006, yb], [0.03, yb + 0.009], [0.0128, yb + 0.012]], segs, { q, k: 0, crease: 3 });
  }
  const top = yc + candle;
  revolve(ug, 'wax', q === 0
    ? [[0.0125, yc - 0.004], [0.0125, top - 0.002], [0.0108, top], [0.004, top - 0.0006], [0, top - 0.0022]]
    : [[0.0125, yc - 0.004], [0.0125, top], [0, top]], segs, { q, k: 0 });
  if (q === 0) block(ug, 'iron', 0, 0, top - 0.003, top + 0.007, 0.0008, 0.0008);
  flame(ug, q, 0, top + 0.003, 0, flameH, flameH * 0.22);
  g.add(ug, M(mT(x, y, z), mS(k)));
}

function finialProfile(y0, r0, h) {
  const s = h / 0.072;
  const Y = (v) => y0 + v * s, R = (v) => v * s;
  return cat(
    [[0, Y(0)], [r0, Y(0)], [r0, Y(0.004)]],
    bez([r0, Y(0.004)], [R(0.022), Y(0.005)], [R(0.02), Y(0.008)], [R(0.02), Y(0.012)], 5),
    [[R(0.014), Y(0.012)]],
    arc(0, Y(0.027), R(0.016), -65, 65, 10),
    [[R(0.006), Y(0.043)], [R(0.006), Y(0.045)]],
    arc(R(0.009), Y(0.047), R(0.003), -90, 90, 4),
    [[R(0.008), Y(0.05)]],
    bez([R(0.008), Y(0.05)], [R(0.008), Y(0.058)], [R(0.002), Y(0.064)], [0, Y(0.072)], 6),
  );
}

function cyma(r0, y0, w, h, n = 8) {
  return bez([r0, y0], [r0 + w * 0.65, y0 + h * 0.05], [r0 + w * 0.35, y0 + h * 0.95], [r0 + w, y0 + h], n);
}

const NARROW = mS(0.88, 1, 0.88);

function pierGeo(q, xg, xb) {
  const g = new Geo();
  const sq = regular(4);
  const bH = 0.12 + xb, nT = bH - 0.04;
  const gH = 0.244 + xg, yS = bH + 0.012, yE = yS + gH;
  const yA = yE + 0.01, yF = yA + 0.014, yC0 = yF + 0.002, yC1 = yC0 + 0.018, yC = yC1 + 0.008;
  const roofTop = yC + 0.076, yV0 = roofTop + 0.004, yV1 = yV0 + 0.016, fTop = yV1 + 0.056;
  const roof = (n) => bez([0.154, yC], [0.132, yC + 0.034], [0.074, yC + 0.046], [0.05, roofTop], n);
  if (q === 2) {
    sweep(g, 'gilt', sq, [[0.17, 0], [0.17, 0.026], [0.112, 0.062], [0.136, bH], [0, bH + 0.012]], { crease: 0.3, q });
    const u = new Geo();
    for (let k = 0; k < 4; k++) {
      const { nrm, tan } = sideFrame(4, 0, k);
      const c0 = mul(nrm, 0.122);
      pane(u, add(add(c0, mul(tan, -0.122)), [0, yS, 0]), add(add(c0, mul(tan, 0.122)), [0, yS, 0]), add(add(c0, mul(tan, 0.122)), [0, yE, 0]), add(add(c0, mul(tan, -0.122)), [0, yE, 0]));
      const cd = mul(cornerDir(4, 0, k), Math.SQRT2), a = mul(nrm, 0.022), b = mul(tan, 0.022);
      const o = mul(cd, 0.13);
      const p0 = sub(o, b), p2 = sub(o, a);
      u.quad('gilt', add(p0, [0, yS, 0]), add(o, [0, yS, 0]), add(o, [0, yE, 0]), add(p0, [0, yE, 0]), nrm);
      u.quad('gilt', add(o, [0, yS, 0]), add(p2, [0, yS, 0]), add(p2, [0, yE, 0]), add(o, [0, yE, 0]), tan.map((v) => -v));
    }
    sweep(u, 'gilt', sq, [[0, yE], [0.13, yE], [0.16, yC0 + 0.01], [0.15, yC], [0.04, roofTop]], { crease: 0.3, q });
    revolve(u, 'gilt', [[0.04, roofTop], [0.02, yV1 + 0.02], [0, fTop]], 4, { q, rot: Math.PI / 4, crease: 0.3 });
    flame(u, q, 0, yS + gH * 0.42, 0, 0.065, 0.015);
    g.add(u, NARROW);
    return g;
  }
  const hi = q === 0;
  seqSweep(g, sq, [
    ['gilt', cat([[0.17, 0], [0.17, 0.022], [0.166, 0.026], [0.16, 0.026]], bez([0.16, 0.026], [0.16, 0.046], [0.132, 0.038], [0.132, 0.058], 6), [[0.132, 0.062], [0.112, 0.062]])],
    ['blue', [[0.112, 0.062], [0.112, nT]]],
    ['gilt', cat([[0.112, nT]], arc(0.112, nT + 0.005, 0.005, -90, 90, 4), ell(0.134, nT + 0.01, 0.022, 0.018, 180, 90, 5), [[0.138, nT + 0.028], [0.138, bH], [0.12, bH]])],
  ], { q });
  const u = new Geo();
  sweep(u, 'gilt', sq, cat([[0.136, bH], [0.136, bH + 0.005]], arc(0.13, bH + 0.005, 0.006, 0, 90, 3), [[0.112, bH + 0.011], [0.112, bH + 0.0001], [0, bH + 0.0001]]), { q });
  for (let k = 0; k < 4; k++) {
    const { nrm, tan } = sideFrame(4, 0, k);
    const c0 = mul(nrm, 0.116);
    pane(u, add(add(c0, mul(tan, -0.116)), [0, yS, 0]), add(add(c0, mul(tan, 0.116)), [0, yS, 0]), add(add(c0, mul(tan, 0.116)), [0, yE, 0]), add(add(c0, mul(tan, -0.116)), [0, yE, 0]));
    const cp = mul(cornerDir(4, 0, k), 0.119 * Math.SQRT2);
    bar(u, 'gilt', [cp[0], yS, cp[2]], [cp[0], yE, cp[2]], 0.022, 0.022, { side: [1, 0, 0], ch: hi ? 0.003 : 0, caps: false });
    if (hi) {
      block(u, 'gilt', cp[0], cp[2], yS, yS + 0.012, 0.0145, 0.0145);
      block(u, 'gilt', cp[0], cp[2], yE - 0.014, yE, 0.0145, 0.0145);
      const r = mul(nrm, 0.1205);
      for (const yy of [yS + 0.006, yE - 0.007]) bar(u, 'gilt', add(add(r, mul(tan, -0.109)), [0, yy, 0]), add(add(r, mul(tan, 0.109)), [0, yy, 0]), 0.012, 0.009, { side: UP, caps: false });
    }
  }
  seqSweep(u, sq, [
    ['gilt', [[0, yE], [0.132, yE], [0.132, yA], [0.128, yA]]],
    ['blue', [[0.128, yA], [0.128, yF]]],
    ['gilt', cat([[0.128, yF], [0.133, yF], [0.133, yC0]], cyma(0.133, yC0, 0.027, 0.018, 6), [[0.16, yC], [0.154, yC]], roof(8), [[0.05, roofTop + 0.004], [0.034, roofTop + 0.004]])],
  ], { q });
  if (hi) {
    for (let k = 0; k < 4; k++) {
      const cd = mul(cornerDir(4, 0, k), Math.SQRT2);
      tube(u, 'gilt', roof(5).map(([d, y]) => [cd[0] * d, y + 0.003, cd[2] * d]), 0.0045, 4, { caps: false, rot: Math.PI / 4 });
    }
  }
  sweep(u, 'iron', sq, [[0.034, yV0], [0.034, yV1], [0, yV1]], { q });
  for (const y of [yV0, yV1 - 0.004]) sweep(u, 'gilt', sq, [[0.044, y], [0.044, y + 0.004], [0.034, y + 0.004]], { q });
  if (hi) for (let k = 0; k < 4; k++) {
    const { nrm, tan } = sideFrame(4, 0, k);
    for (const s of [-0.014, 0.014]) {
      const p = add(mul(nrm, 0.04), mul(tan, s));
      sweep(u, 'gilt', rectOl(0.0035, 0.0035), [[0, yV0 + 0.004], [0, yV1 - 0.004]], { X: mT(p[0], 0, p[2]) });
    }
  }
  revolve(u, 'gilt', hi ? finialProfile(yV1, 0.034, fTop - yV1) : [[0.034, yV1], [0.02, yV1 + 0.012], [0.017, yV1 + 0.027], [0.008, yV1 + 0.045], [0.012, yV1 + 0.05], [0, fTop]], [10, 6][q], { q, k: hi ? 3 : 1 });
  candleUnit(u, q, 0, bH, 0, { k: 1.3, stem: 0.03 + xg * 0.45, candle: 0.042, flameH: 0.05 });
  g.add(u, NARROW);
  return g;
}

export function pierLantern({ size = 'newel' } = {}) {
  const gate = size === 'gate';
  const s = gate ? 0.56 / 0.34 : 1;
  const xg = gate ? 0.1 : 0, xb = gate ? 0.0486 : 0;
  const lods = [];
  for (const q of [0, 1, 2]) lods.push(new Geo().add(pierGeo(q, xg, xb), mS(s)).finish(0.035 * s, MATERIALS, lods[0]));
  return { lods };
}
