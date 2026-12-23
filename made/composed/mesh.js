import { occludedWhenAsked } from '../../pipeline/bake/made/lantern.js';
import { bakeOcclusion, carriedOcclusion } from '../../pipeline/bake/made/occlusion.js';
import { add, cross, determinant, dot, length, normalMatrix, seedWith, sub, triangulate, unit } from './space.js';

const UNGIVEN = [NaN, NaN];
const empty = () => ({ pos: [], nrm: [], grn: [], uv: [], cut: [], idx: [] });
const cornerOf = (s, i) => ({ p: s.pos.slice(3 * i, 3 * i + 3), n: s.nrm.slice(3 * i, 3 * i + 3), g: s.grn.slice(3 * i, 3 * i + 3), uv: s.uv.slice(2 * i, 2 * i + 2), cut: s.cut[i] });

export class Mesh {
  constructor() { Object.assign(this, { parts: {}, cut: 0, begun: 0, placed: 0 }); }

  part(m) { return (this.parts[m] ??= empty()); }

  begin(seed = ++this.begun) {
    this.cut = seedWith(seed, 0);
    return this;
  }

  vert(m, p, n, g = p, uv = null, cut = this.cut) {
    const q = this.part(m);
    q.pos.push(p[0], p[1], p[2]);
    q.nrm.push(n[0], n[1], n[2]);
    q.grn.push(g[0], g[1], g[2]);
    q.uv.push(...(uv ?? UNGIVEN));
    q.cut.push(cut);
    return q.pos.length / 3 - 1;
  }

  tri(m, a, b, c) {
    const q = this.part(m), P = q.pos, N = q.nrm, p = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    const f = cross(sub(p(b), p(a)), sub(p(c), p(a)));
    if (length(f) < 1e-14) return;
    const ns = [0, 1, 2].map((k) => N[3 * a + k] + N[3 * b + k] + N[3 * c + k]);
    if (dot(f, ns) < 0) q.idx.push(a, c, b); else q.idx.push(a, b, c);
  }

  quad(m, corners, n, grains = corners, uvs = null) {
    const ids = corners.map((p, i) => this.vert(m, p, n, grains[i], uvs?.[i]));
    this.tri(m, ids[0], ids[1], ids[2]);
    this.tri(m, ids[0], ids[2], ids[3]);
  }

  polygon(m, points, n, triangles, grains = points, uvs = null) {
    const ids = points.map((p, i) => this.vert(m, p, n, grains[i], uvs?.[i]));
    for (const [a, b, c] of triangles) this.tri(m, ids[a], ids[b], ids[c]);
  }

  grid(m, P, N, G = P, UV = null) {
    const ids = P.map((row, i) => row.map((p, j) => this.vert(m, p, N[i][j], G[i][j], UV?.[i][j])));
    for (let i = 0; i + 1 < ids.length; i++) {
      for (let j = 0; j + 1 < ids[i].length; j++) {
        this.tri(m, ids[i][j], ids[i + 1][j], ids[i + 1][j + 1]);
        this.tri(m, ids[i][j], ids[i + 1][j + 1], ids[i][j + 1]);
      }
    }
  }

  place(other, matrix, { grain = null, seed = ++this.placed } = {}) {
    const rows = normalMatrix(matrix), size = determinant(matrix), flip = size < 0, sign = flip ? -1 : 1, grown = Math.cbrt(Math.abs(size)), k = Math.abs(grown - 1) < 1e-9 ? 1 : grown;
    const [a, b, c, d, e, f, g, h, i, tx, ty, tz] = matrix, [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = rows;
    for (const [m, s] of Object.entries(other.parts)) {
      const q = this.part(m), base = q.pos.length / 3, { pos, nrm, grn } = s;
      for (let v = 0; v < pos.length; v += 3) {
        const x = pos[v], y = pos[v + 1], z = pos[v + 2], nx = nrm[v], ny = nrm[v + 1], nz = nrm[v + 2];
        const mx = ax * nx + bx * ny + cx * nz, my = ay * nx + by * ny + cy * nz, mz = az * nx + bz * ny + cz * nz, l = (Math.sqrt(mx * mx + my * my + mz * mz) || 1) * sign;
        q.pos.push(a * x + d * y + g * z + tx, b * x + e * y + h * z + ty, c * x + f * y + i * z + tz);
        q.nrm.push(mx / l, my / l, mz / l);
        const [gx, gy, gz] = grain ? grain([grn[v] * k, grn[v + 1] * k, grn[v + 2] * k]) : [grn[v] * k, grn[v + 1] * k, grn[v + 2] * k];
        q.grn.push(gx, gy, gz);
      }
      for (const v of s.uv) q.uv.push(v * k);
      for (const cut of s.cut) q.cut.push(seedWith(seed, cut));
      for (let t = 0; t < s.idx.length; t += 3) q.idx.push(base + s.idx[t], base + s.idx[t + (flip ? 2 : 1)], base + s.idx[t + (flip ? 1 : 2)]);
    }
    return this;
  }

  fans(m, polygons) {
    for (const polygon of polygons) {
      const ids = polygon.map(({ p, n, g, uv, cut }) => this.vert(m, p, unit(n), g, uv, cut));
      for (let k = 1; k + 1 < ids.length; k++) this.part(m).idx.push(ids[0], ids[k], ids[k + 1]);
    }
  }

  band(to, axis, low, high) {
    for (const from of Object.keys(this.parts).filter((m) => m !== to)) {
      const s = this.parts[from], kept = [], inside = [];
      for (let t = 0; t < s.idx.length; t += 3) {
        const triangle = [0, 1, 2].map((k) => cornerOf(s, s.idx[t + k]));
        const banded = clipped(clipped(triangle, axis, low, 1), axis, high, -1);
        if (banded.length < 3) { kept.push(triangle); continue; }
        inside.push(banded);
        for (const piece of [clipped(triangle, axis, low, -1), clipped(triangle, axis, high, 1)]) if (piece.length >= 3) kept.push(piece);
      }
      this.parts[from] = empty();
      this.fans(from, kept);
      this.fans(to, inside);
    }
    return this;
  }

  print(to, axis, sign, shape, { on = null, over = null, cell = 0 } = {}) {
    const [a, b] = ACROSS[axis], pieces = triangulate(shape).map((t) => t.map((k) => shape[k]));
    const low = [0, 1].map((k) => Math.min(...shape.map((p) => p[k]))), high = [0, 1].map((k) => Math.max(...shape.map((p) => p[k])));
    const lines = cell > 0 ? [a, b].flatMap((k, j) => Array.from({ length: Math.max(0, Math.floor((high[j] - low[j]) / cell)) }, (_, i) => [k, low[j] + (i + 1) * cell])) : [];
    const edges = pieces.map((piece) => piece.map((u, i) => { const v = piece[(i + 1) % 3]; return (p) => (v[0] - u[0]) * (p[b] - u[1]) - (v[1] - u[1]) * (p[a] - u[0]); }));
    for (const from of Object.keys(this.parts).filter((m) => m !== to && (!on || m === on))) {
      const s = this.parts[from], kept = [], inside = [];
      for (let t = 0; t < s.idx.length; t += 3) {
        const triangle = [0, 1, 2].map((k) => cornerOf(s, s.idx[t + k]));
        const n = triangle.reduce((sum, c) => add(sum, c.n), [0, 0, 0]), centre = triangle.reduce((sum, c) => add(sum, c.p), [0, 0, 0]).map((v) => v / 3);
        const apart = [a, b].some((k, j) => triangle.every((c) => c.p[k] < low[j]) || triangle.every((c) => c.p[k] > high[j]));
        if (apart || n[axis] * sign < FACING * length(n) || (over !== null && (centre[axis] - over) * sign < 0)) { kept.push(triangle); continue; }
        let rest = lines.reduce((polygons, [k, level]) => polygons.flatMap((polygon) => halves(polygon, (p) => p[k] - level).filter((half) => half.length >= 3)), [triangle]);
        for (const sides of edges) {
          const outside = [];
          for (const polygon of rest) {
            let core = polygon;
            const cut = [];
            for (const side of sides) {
              const [front, back] = halves(core, side);
              if (back.length >= 3) cut.push(back);
              core = front;
              if (core.length < 3) break;
            }
            if (core.length < 3) { outside.push(polygon); continue; }
            inside.push(core);
            outside.push(...cut);
          }
          rest = outside;
        }
        kept.push(...rest);
      }
      this.parts[from] = empty();
      this.fans(from, kept);
      this.fans(to, inside);
    }
    return this;
  }

  triangles() { return Object.values(this.parts).reduce((n, s) => n + s.idx.length / 3, 0); }

  finish(reach, words, finer = null) {
    const names = Object.keys(this.parts).filter((m) => this.parts[m].idx.length);
    let nv = 0, ni = 0;
    for (const m of names) { nv += this.parts[m].pos.length; ni += this.parts[m].idx.length; }
    const position = new Float32Array(nv), normal = new Float32Array(nv), grain = new Float32Array(nv), uv = new Float32Array((nv / 3) * 2), cut = new Uint32Array(nv / 3), index = new Uint32Array(ni), groups = [];
    let ov = 0, oi = 0;
    for (const m of names) {
      const s = this.parts[m];
      position.set(s.pos, ov);
      normal.set(s.nrm, ov);
      grain.set(s.grn, ov);
      uv.set(s.uv, (ov / 3) * 2);
      cut.set(s.cut, ov / 3);
      for (let k = 0; k < s.idx.length; k++) index[oi + k] = s.idx[k] + ov / 3;
      groups.push({ material: m, start: oi, count: s.idx.length });
      ov += s.pos.length;
      oi += s.idx.length;
    }
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < position.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], position[i + k]); max[k] = Math.max(max[k], position[i + k]); }
    return occludedWhenAsked({ position, normal, grain, uv, cut, index, groups, triangles: ni / 3, bounds: { min, max } }, () => (finer ? carriedOcclusion(position, normal, index, groups, finer, reach) : bakeOcclusion(position, normal, index, groups.map((g) => ({ ...g, material: words[g.material] })), reach)));
  }
}

const mixed = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
const between = (a, b, t) => ({ p: mixed(a.p, b.p, t), n: mixed(a.n, b.n, t), g: mixed(a.g, b.g, t), uv: mixed(a.uv, b.uv, t), cut: a.cut });
const ACROSS = [[1, 2], [0, 2], [0, 1]];
const FACING = 0.2;

function halves(polygon, side) {
  const front = [], back = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length], da = side(a.p), db = side(b.p);
    (da >= 0 ? front : back).push(a);
    if ((da >= 0) !== (db >= 0)) {
      const cut = between(a, b, da / (da - db));
      front.push(cut);
      back.push(cut);
    }
  });
  return [front, back];
}

function clipped(polygon, axis, level, keep) {
  const out = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length], da = (a.p[axis] - level) * keep, db = (b.p[axis] - level) * keep;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) out.push(between(a, b, da / (da - db)));
  });
  return out;
}

export function smoothNormals(P, { closedU = false, outward = null } = {}) {
  const rows = P.length, cols = P[0].length, N = P.map((row) => row.map(() => [0, 0, 0]));
  for (let i = 0; i + 1 < rows; i++) {
    for (let j = 0; j + 1 < cols; j++) {
      const f = cross(sub(P[i + 1][j], P[i][j]), sub(P[i][j + 1], P[i][j]));
      for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) N[a][b] = add(N[a][b], f);
    }
  }
  if (closedU) for (const row of N) { const s = add(row[0], row[cols - 1]); row[0] = s; row[cols - 1] = s; }
  let facing = 0;
  if (outward) P.forEach((row, i) => row.forEach((p, j) => { facing += dot(N[i][j], outward(p)); }));
  const sign = facing < 0 ? -1 : 1;
  return N.map((row) => row.map((n) => unit(n).map((v) => v * sign)));
}
