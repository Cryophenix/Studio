const CELL = 3;
const FLOOR_SLOPE = 0.7;
const FLOOR = 1, WATER = 2;
const EDGE = 1e-4;
const FLAT = 1e-9;
const CORNERS_A_STEP = 0x3ffff;
const TRIANGLES_A_STEP = 0x7ff;

function separated(ax, ay, bx, by, cx, cy, x0, y0, x1, y1) {
  const inside = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  let below = 0, above = 0;
  for (let k = 0; k < 4; k++) {
    const x = k & 1 ? x1 : x0, y = k & 2 ? y1 : y0;
    const s = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (s < 0) below++; else if (s > 0) above++;
  }
  if (Math.abs(inside) < FLAT) return below === 4 || above === 4;
  return inside > 0 ? below === 4 : above === 4;
}

export function* creatingTerrain(sources, cellSide = CELL) {
  let total = 0;
  for (const s of sources) total += (s.index ? s.index.length : s.position.length / 3) / 3;
  const tri = new Float32Array(total * 9), flags = new Uint8Array(total);
  let count = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { position, index, water } of sources) {
    const corners = index ? index.length : position.length / 3;
    for (let i = 0; i < corners; i += 3) {
      if (!(i & CORNERS_A_STEP)) yield;
      const o = count * 9;
      for (let k = 0; k < 3; k++) {
        const v = (index ? index[i + k] : i + k) * 3;
        tri[o + k * 3] = position[v];
        tri[o + k * 3 + 1] = position[v + 2];
        tri[o + k * 3 + 2] = position[v + 1];
      }
      const ux = tri[o + 3] - tri[o], uy = tri[o + 4] - tri[o + 1], uh = tri[o + 5] - tri[o + 2];
      const vx = tri[o + 6] - tri[o], vy = tri[o + 7] - tri[o + 1], vh = tri[o + 8] - tri[o + 2];
      const nx = uy * vh - uh * vy, ny = uh * vx - ux * vh, up = uy * vx - ux * vy;
      const length = Math.hypot(nx, ny, up);
      if (length < FLAT) continue;
      flags[count] = (up / length > FLOOR_SLOPE ? FLOOR : 0) | (water ? WATER : 0);
      for (let k = 0; k < 3; k++) {
        const x = tri[o + k * 3], y = tri[o + k * 3 + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      count++;
    }
  }
  const columns = Math.max(1, Math.ceil((maxX - minX) / cellSide)), rows = Math.max(1, Math.ceil((maxY - minY) / cellSide));
  const column = (x) => Math.min(columns - 1, Math.max(0, Math.floor((x - minX) / cellSide)));
  const row = (y) => Math.min(rows - 1, Math.max(0, Math.floor((y - minY) / cellSide)));
  const cells = columns * rows;
  const eachEntry = function* (visit) {
    for (let t = 0; t < count; t++) {
      if (!(t & TRIANGLES_A_STEP)) yield;
      const o = t * 9, ax = tri[o], ay = tri[o + 1], bx = tri[o + 3], by = tri[o + 4], cx = tri[o + 6], cy = tri[o + 7];
      const i0 = column(Math.min(ax, bx, cx)), i1 = column(Math.max(ax, bx, cx)), j0 = row(Math.min(ay, by, cy)), j1 = row(Math.max(ay, by, cy));
      const large = (i1 - i0 + 1) * (j1 - j0 + 1) > 4;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          if (large) {
            const x0 = minX + i * cellSide, y0 = minY + j * cellSide, x1 = x0 + cellSide, y1 = y0 + cellSide;
            if (separated(ax, ay, bx, by, cx, cy, x0, y0, x1, y1) || separated(bx, by, cx, cy, ax, ay, x0, y0, x1, y1) || separated(cx, cy, ax, ay, bx, by, x0, y0, x1, y1)) continue;
          }
          visit(j * columns + i, t);
        }
      }
    }
  };
  const start = new Uint32Array(cells + 1);
  yield* eachEntry((cell) => { start[cell + 1]++; });
  for (let c = 0; c < cells; c++) start[c + 1] += start[c];
  const list = new Uint32Array(start[cells]), cursor = start.slice(0, cells);
  yield* eachEntry((cell, t) => { list[cursor[cell]++] = t; });

  const terrain = {
    bounds: { minX, minY, maxX, maxY },
    triangles: count,
    wet: false,
    wallAlong: [0, 0],

    floor(x, y, top) {
      if (x < minX || x > maxX || y < minY || y > maxY) return NaN;
      const cell = row(y) * columns + column(x);
      let best = -Infinity;
      terrain.wet = false;
      for (let e = start[cell], last = start[cell + 1]; e < last; e++) {
        const t = list[e];
        if (!(flags[t] & FLOOR)) continue;
        const o = t * 9, ax = tri[o], ay = tri[o + 1], bx = tri[o + 3], by = tri[o + 4], cx = tri[o + 6], cy = tri[o + 7];
        const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
        const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
        if (u < -EDGE || v < -EDGE || u + v > 1 + EDGE) continue;
        const h = u * tri[o + 2] + v * tri[o + 5] + (1 - u - v) * tri[o + 8];
        if (h <= top && h > best) { best = h; terrain.wet = (flags[t] & WATER) !== 0; }
      }
      return best === -Infinity ? NaN : best;
    },

    hit(x0, y0, x1, y1, h) {
      const i0 = column(Math.min(x0, x1)), i1 = column(Math.max(x0, x1)), j0 = row(Math.min(y0, y1)), j1 = row(Math.max(y0, y1));
      const rx = x1 - x0, ry = y1 - y0;
      let nearest = 1;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const cell = j * columns + i;
          for (let e = start[cell], last = start[cell + 1]; e < last; e++) {
            const o = list[e] * 9, ah = tri[o + 2], bh = tri[o + 5], ch = tri[o + 8];
            const a = ah >= h, b = bh >= h, c = ch >= h;
            if (a === b && b === c) continue;
            const lone = a === b ? 2 : a === c ? 1 : 0;
            const l = o + lone * 3, m = o + ((lone + 1) % 3) * 3, n = o + ((lone + 2) % 3) * 3;
            const s = (h - tri[l + 2]) / (tri[m + 2] - tri[l + 2]), r = (h - tri[l + 2]) / (tri[n + 2] - tri[l + 2]);
            const px = tri[l] + (tri[m] - tri[l]) * s, py = tri[l + 1] + (tri[m + 1] - tri[l + 1]) * s;
            const qx = tri[l] + (tri[n] - tri[l]) * r, qy = tri[l + 1] + (tri[n + 1] - tri[l + 1]) * r;
            const sx = qx - px, sy = qy - py, cross = rx * sy - ry * sx;
            if (Math.abs(cross) < 1e-12) continue;
            const t = ((px - x0) * sy - (py - y0) * sx) / cross;
            const w = ((px - x0) * ry - (py - y0) * rx) / cross;
            if (t >= 0 && t < nearest && w >= -EDGE && w <= 1 + EDGE) {
              nearest = t;
              terrain.wallAlong[0] = sx;
              terrain.wallAlong[1] = sy;
            }
          }
        }
      }
      return nearest;
    },

    crowded(x, y, h, reach, feelers) {
      const i0 = column(x - reach), i1 = column(x + reach), j0 = row(y - reach), j1 = row(y + reach);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const cell = j * columns + i;
          for (let e = start[cell], last = start[cell + 1]; e < last; e++) {
            const o = list[e] * 9, ah = tri[o + 2], bh = tri[o + 5], ch = tri[o + 8];
            const a = ah >= h, b = bh >= h, c = ch >= h;
            if (a === b && b === c) continue;
            const lone = a === b ? 2 : a === c ? 1 : 0;
            const l = o + lone * 3, m = o + ((lone + 1) % 3) * 3, n = o + ((lone + 2) % 3) * 3;
            const s = (h - tri[l + 2]) / (tri[m + 2] - tri[l + 2]), r = (h - tri[l + 2]) / (tri[n + 2] - tri[l + 2]);
            const px = tri[l] + (tri[m] - tri[l]) * s - x, qx = tri[l] + (tri[n] - tri[l]) * r - x, slack = reach + EDGE * Math.abs(qx - px);
            if ((px > slack && qx > slack) || (px < -slack && qx < -slack)) continue;
            const py = tri[l + 1] + (tri[m + 1] - tri[l + 1]) * s - y, qy = tri[l + 1] + (tri[n + 1] - tri[l + 1]) * r - y;
            for (let f = 0; f < feelers.length; f++) {
              const rx = feelers[f][0] * reach, ry = feelers[f][1] * reach, sx = qx - px, sy = qy - py, cross = rx * sy - ry * sx;
              if (Math.abs(cross) < 1e-12) continue;
              const t = (px * sy - py * sx) / cross, w = (px * ry - py * rx) / cross;
              if (t >= 0 && t < 1 && w >= -EDGE && w <= 1 + EDGE) return true;
            }
          }
        }
      }
      return false;
    },
  };
  return terrain;
}
