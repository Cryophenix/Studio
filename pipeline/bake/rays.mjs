const LEAF = 4;
const BINS = 12;
const DEEPEST = 64;
const NOTHING = -1;
const FLAT = 1e-6;

const areaOf = (x, y, z) => x * y + y * z + z * x;

export function treeOver(corners) {
  const count = corners.length / 9, most = Math.max(1, count * 2), order = new Uint32Array(count), bounds = new Float32Array(count * 6), boxes = new Float32Array(most * 6), links = new Int32Array(most * 2);
  for (let t = 0; t < count; t++) {
    order[t] = t;
    for (let a = 0; a < 3; a++) {
      const p = corners[t * 9 + a], q = corners[t * 9 + 3 + a], r = corners[t * 9 + 6 + a];
      bounds[t * 6 + a] = p < q ? (p < r ? p : r) : q < r ? q : r;
      bounds[t * 6 + 3 + a] = p > q ? (p > r ? p : r) : q > r ? q : r;
    }
  }
  const counts = new Int32Array(BINS), bins = new Float64Array(BINS * 6), rightCost = new Float64Array(BINS), middles = new Float64Array(6);
  let nodes = 0;
  const bounded = (node, from, to) => {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, mx0 = Infinity, my0 = Infinity, mz0 = Infinity, mx1 = -Infinity, my1 = -Infinity, mz1 = -Infinity;
    for (let i = from; i < to; i++) {
      const t = order[i] * 6, a = bounds[t], b = bounds[t + 1], c = bounds[t + 2], d = bounds[t + 3], e = bounds[t + 4], f = bounds[t + 5], mx = a + d, my = b + e, mz = c + f;
      if (a < x0) x0 = a;
      if (b < y0) y0 = b;
      if (c < z0) z0 = c;
      if (d > x1) x1 = d;
      if (e > y1) y1 = e;
      if (f > z1) z1 = f;
      if (mx < mx0) mx0 = mx;
      if (my < my0) my0 = my;
      if (mz < mz0) mz0 = mz;
      if (mx > mx1) mx1 = mx;
      if (my > my1) my1 = my;
      if (mz > mz1) mz1 = mz;
    }
    const at = node * 6;
    boxes[at] = x0;
    boxes[at + 1] = y0;
    boxes[at + 2] = z0;
    boxes[at + 3] = x1;
    boxes[at + 4] = y1;
    boxes[at + 5] = z1;
    middles[0] = mx0;
    middles[1] = my0;
    middles[2] = mz0;
    middles[3] = mx1;
    middles[4] = my1;
    middles[5] = mz1;
  };
  const splitOf = (from, to) => {
    const sx = middles[3] - middles[0], sy = middles[4] - middles[1], sz = middles[5] - middles[2], axis = sx >= sy ? (sx >= sz ? 0 : 2) : sy >= sz ? 1 : 2, span = middles[axis + 3] - middles[axis], first = middles[axis];
    if (span < FLAT) return null;
    const scale = BINS / span;
    counts.fill(0);
    for (let b = 0; b < BINS * 6; b += 6) {
      bins[b] = bins[b + 1] = bins[b + 2] = Infinity;
      bins[b + 3] = bins[b + 4] = bins[b + 5] = -Infinity;
    }
    for (let i = from; i < to; i++) {
      const t = order[i] * 6, found = ((bounds[t + axis] + bounds[t + 3 + axis] - first) * scale) | 0, k = found < BINS ? found : BINS - 1, b = k * 6;
      counts[k]++;
      if (bounds[t] < bins[b]) bins[b] = bounds[t];
      if (bounds[t + 1] < bins[b + 1]) bins[b + 1] = bounds[t + 1];
      if (bounds[t + 2] < bins[b + 2]) bins[b + 2] = bounds[t + 2];
      if (bounds[t + 3] > bins[b + 3]) bins[b + 3] = bounds[t + 3];
      if (bounds[t + 4] > bins[b + 4]) bins[b + 4] = bounds[t + 4];
      if (bounds[t + 5] > bins[b + 5]) bins[b + 5] = bounds[t + 5];
    }
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, held = 0;
    const grow = (b) => {
      x0 = Math.min(x0, bins[b]);
      y0 = Math.min(y0, bins[b + 1]);
      z0 = Math.min(z0, bins[b + 2]);
      x1 = Math.max(x1, bins[b + 3]);
      y1 = Math.max(y1, bins[b + 4]);
      z1 = Math.max(z1, bins[b + 5]);
    };
    for (let k = BINS - 1; k > 0; k--) {
      grow(k * 6);
      held += counts[k];
      rightCost[k] = held ? held * areaOf(x1 - x0, y1 - y0, z1 - z0) : Infinity;
    }
    x0 = y0 = z0 = Infinity;
    x1 = y1 = z1 = -Infinity;
    held = 0;
    let best = Infinity, at = 0;
    for (let k = 0; k + 1 < BINS; k++) {
      grow(k * 6);
      held += counts[k];
      const cost = held ? held * areaOf(x1 - x0, y1 - y0, z1 - z0) + rightCost[k + 1] : Infinity;
      if (cost < best) {
        best = cost;
        at = k + 1;
      }
    }
    let i = from, j = to - 1;
    while (i <= j) {
      const one = order[i], t = one * 6;
      if ((((bounds[t + axis] + bounds[t + 3 + axis] - first) * scale) | 0) < at) i++;
      else {
        order[i] = order[j];
        order[j--] = one;
      }
    }
    return i > from && i < to ? i : null;
  };
  const build = (from, to, depth) => {
    const node = nodes++;
    bounded(node, from, to);
    const middle = to - from > LEAF && depth < DEEPEST - 2 ? splitOf(from, to) : null;
    if (middle === null) {
      links[node * 2] = -from - 1;
      links[node * 2 + 1] = to;
      return node;
    }
    build(from, middle, depth + 1);
    links[node * 2] = build(middle, to, depth + 1);
    return node;
  };
  if (count) build(0, count, 0);
  const sorted = new Float32Array(corners.length);
  for (let i = 0; i < count; i++) for (let k = 0, to = i * 9, from = order[i] * 9; k < 9; k++) sorted[to + k] = corners[from + k];
  return { boxes: boxes.subarray(0, nodes * 6), links: links.subarray(0, nodes * 2), corners: sorted, order };
}

export function caster({ boxes, links, corners }) {
  const stack = new Int32Array(DEEPEST), entered = new Float64Array(DEEPEST);
  return function cast(ox, oy, oz, dx, dy, dz, farthest, least = 0, any = false) {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz, sx = dx < 0 ? 3 : 0, sy = dy < 0 ? 4 : 1, sz = dz < 0 ? 5 : 2, ex = 3 - sx, ey = 5 - sy, ez = 7 - sz;
    let near = farthest, hit = NOTHING, depth = 0;
    const enters = (b) => {
      let enter = (boxes[b + sx] - ox) * ix, leave = (boxes[b + ex] - ox) * ix;
      const y0 = (boxes[b + sy] - oy) * iy, y1 = (boxes[b + ey] - oy) * iy, z0 = (boxes[b + sz] - oz) * iz, z1 = (boxes[b + ez] - oz) * iz;
      if (y0 > enter) enter = y0;
      if (z0 > enter) enter = z0;
      if (enter < 0) enter = 0;
      if (y1 < leave) leave = y1;
      if (z1 < leave) leave = z1;
      return enter <= leave ? enter : Infinity;
    };
    if (links.length) {
      entered[depth] = enters(0);
      stack[depth++] = 0;
    }
    while (depth) {
      depth--;
      if (!(entered[depth] <= near)) continue;
      const node = stack[depth], link = links[node * 2];
      if (link >= 0) {
        const one = enters((node + 1) * 6), other = enters(link * 6), isNearer = one <= other;
        const last = isNearer ? other : one, first = isNearer ? one : other;
        if (last <= near) {
          entered[depth] = last;
          stack[depth++] = isNearer ? link : node + 1;
        }
        if (first <= near) {
          entered[depth] = first;
          stack[depth++] = isNearer ? node + 1 : link;
        }
        continue;
      }
      for (let t = -link - 1, end = links[node * 2 + 1]; t < end; t++) {
        const c = t * 9, ax = corners[c], ay = corners[c + 1], az = corners[c + 2];
        const ux = corners[c + 3] - ax, uy = corners[c + 4] - ay, uz = corners[c + 5] - az, vx = corners[c + 6] - ax, vy = corners[c + 7] - ay, vz = corners[c + 8] - az;
        const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx, det = ux * px + uy * py + uz * pz;
        if (Math.abs(det) < 1e-12) continue;
        const tx = ox - ax, ty = oy - ay, tz = oz - az, u = (tx * px + ty * py + tz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux, v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const d = (vx * qx + vy * qy + vz * qz) / det;
        if (d > least && (d < near || (d === near && t < hit))) {
          near = d;
          hit = t;
          if (any) {
            cast.distance = near;
            return hit;
          }
        }
      }
    }
    cast.distance = near;
    return hit;
  };
}

export function facing(corners, t) {
  const c = t * 9, ux = corners[c + 3] - corners[c], uy = corners[c + 4] - corners[c + 1], uz = corners[c + 5] - corners[c + 2], vx = corners[c + 6] - corners[c], vy = corners[c + 7] - corners[c + 1], vz = corners[c + 8] - corners[c + 2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}
