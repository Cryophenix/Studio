#include "kernel.h"

#define RAYS 16
#define LANES (RAYS / 4)
#define RINGS 3
#define LIFT 0.004f
#define SLACK 1e-6f
#define SAME_SIDE 0.5f

typedef struct { int low[3]; uint64_t wide, tall; float step; } Grid;

static int cellOf(float v, float step) { return (int)__builtin_floorf(v / step); }

static Grid gridOver(const float *P, uint32_t count, const float *Q, uint32_t others, float step) {
  Grid grid = { .step = step };
  int high[3];
  for (int a = 0; a < 3; a++) {
    float low = INFINITY, top = -INFINITY;
    for (uint32_t i = 0; i < count; i++) { low = MIN(low, P[i * 3 + a]); top = MAX(top, P[i * 3 + a]); }
    for (uint32_t i = 0; i < others; i++) { low = MIN(low, Q[i * 3 + a]); top = MAX(top, Q[i * 3 + a]); }
    grid.low[a] = cellOf(low, step) - RINGS - 1;
    high[a] = cellOf(top, step) + RINGS + 1;
  }
  grid.wide = (uint64_t)(high[0] - grid.low[0] + 1);
  grid.tall = (uint64_t)(high[1] - grid.low[1] + 1);
  return grid;
}

static uint64_t keyOf(const Grid *grid, int x, int y, int z) {
  return (uint64_t)(x - grid->low[0]) + grid->wide * ((uint64_t)(y - grid->low[1]) + grid->tall * (uint64_t)(z - grid->low[2]));
}

typedef struct { uint64_t *keys; uint32_t *slots, mask, count; } Table;

static Table tableFor(uint32_t most) {
  uint32_t size = 16;
  while (size < most * 2) size *= 2;
  Table table = { reserve(size * 8), reserve(size * 4), size - 1, 0 };
  __builtin_memset(table.slots, 0xff, size * 4);
  return table;
}

static uint32_t mixed(uint64_t key) {
  key *= 0x9e3779b97f4a7c15ull;
  return (uint32_t)(key >> 32) ^ (uint32_t)key;
}

static uint32_t found(const Table *table, uint64_t key) {
  uint32_t at = mixed(key) & table->mask;
  while (table->slots[at] != NONE && table->keys[at] != key) at = (at + 1) & table->mask;
  return table->slots[at];
}

static Table grown(Table old) {
  Table table = tableFor(old.mask + 1);
  for (uint32_t i = 0; i <= old.mask; i++) if (old.slots[i] != NONE) {
    uint32_t at = mixed(old.keys[i]) & table.mask;
    while (table.slots[at] != NONE) at = (at + 1) & table.mask;
    table.keys[at] = old.keys[i];
    table.slots[at] = old.slots[i];
  }
  table.count = old.count;
  return table;
}

static uint32_t added(Table *table, uint64_t key) {
  if (table->count * 2 > table->mask) *table = grown(*table);
  uint32_t at = mixed(key) & table->mask;
  while (table->slots[at] != NONE && table->keys[at] != key) at = (at + 1) & table->mask;
  if (table->slots[at] == NONE) {
    table->keys[at] = key;
    table->slots[at] = table->count++;
  }
  return table->slots[at];
}

static void cellsOfTriangle(const float *P, const uint32_t *T, uint32_t t, float step, int low[3], int high[3]) {
  for (int a = 0; a < 3; a++) {
    const float p = P[T[t * 3] * 3 + a], q = P[T[t * 3 + 1] * 3 + a], r = P[T[t * 3 + 2] * 3 + a];
    low[a] = cellOf(MIN(p, MIN(q, r)), step);
    high[a] = cellOf(MAX(p, MAX(q, r)), step);
  }
}

typedef struct { float ray[RAYS][3]; float *box[6], *corner[3], *one[3], *other[3]; uint32_t *near; } Shading;

static v128_t at4(const float *list, uint32_t i) { return wasm_v128_load(list + i); }

static float shadeOf(const Shading *s, uint32_t around, const float *p, const float *n, float reach) {
  const float lift = reach * LIFT, behind = -reach * SLACK, farthest = reach * (1 + SLACK), ox = p[0] + n[0] * lift, oy = p[1] + n[1] * lift, oz = p[2] + n[2] * lift;
  const v128_t OX = SPLAT(ox), OY = SPLAT(oy), OZ = SPLAT(oz), NX = SPLAT(n[0]), NY = SPLAT(n[1]), NZ = SPLAT(n[2]), ZERO = SPLAT(0), FAR = SPLAT(farthest * farthest), BEHIND = SPLAT(behind);
  uint32_t count = 0;
  for (uint32_t i = 0; i < around; i += 4) {
    const v128_t gx = wasm_f32x4_max(ZERO, wasm_f32x4_max(SUB(at4(s->box[0], i), OX), SUB(OX, at4(s->box[3], i))));
    const v128_t gy = wasm_f32x4_max(ZERO, wasm_f32x4_max(SUB(at4(s->box[1], i), OY), SUB(OY, at4(s->box[4], i))));
    const v128_t gz = wasm_f32x4_max(ZERO, wasm_f32x4_max(SUB(at4(s->box[2], i), OZ), SUB(OZ, at4(s->box[5], i))));
    const v128_t isFar = wasm_f32x4_gt(DOT(gx, gy, gz, gx, gy, gz), FAR);
    const v128_t d0 = DOT(SUB(at4(s->corner[0], i), OX), SUB(at4(s->corner[1], i), OY), SUB(at4(s->corner[2], i), OZ), NX, NY, NZ);
    const v128_t d1 = ADD(d0, DOT(at4(s->one[0], i), at4(s->one[1], i), at4(s->one[2], i), NX, NY, NZ)), d2 = ADD(d0, DOT(at4(s->other[0], i), at4(s->other[1], i), at4(s->other[2], i), NX, NY, NZ));
    const v128_t isBehind = wasm_v128_and(wasm_f32x4_lt(d0, BEHIND), wasm_v128_and(wasm_f32x4_lt(d1, BEHIND), wasm_f32x4_lt(d2, BEHIND)));
    uint32_t kept = ~wasm_i32x4_bitmask(wasm_v128_or(isFar, isBehind)) & 15;
    for (; kept; kept &= kept - 1) {
      const uint32_t one = i + (uint32_t)__builtin_ctz(kept);
      if (one < around) s->near[count++] = one;
    }
  }
  if (!count) return 1;
  const int isUpright = __builtin_fabsf(n[1]) >= 0.9f;
  float ux = isUpright ? 0 : -n[2], uy = isUpright ? n[2] : 0, uz = isUpright ? -n[1] : n[0];
  const float length = __builtin_sqrtf(ux * ux + uy * uy + uz * uz), scale = length > 0 ? 1 / length : 1;
  ux *= scale; uy *= scale; uz *= scale;
  const float wx = n[1] * uz - n[2] * uy, wy = n[2] * ux - n[0] * uz, wz = n[0] * uy - n[1] * ux;
  float X[RAYS], Y[RAYS], Z[RAYS];
  for (int k = 0; k < RAYS; k++) {
    const float a = s->ray[k][0], b = s->ray[k][1], c = s->ray[k][2];
    X[k] = ux * a + wx * b + n[0] * c;
    Y[k] = uy * a + wy * b + n[1] * c;
    Z[k] = uz * a + wz * b + n[2] * c;
  }
  v128_t DX[LANES], DY[LANES], DZ[LANES], nearest[LANES];
  for (int l = 0; l < LANES; l++) { DX[l] = at4(X, l * 4); DY[l] = at4(Y, l * 4); DZ[l] = at4(Z, l * 4); nearest[l] = SPLAT(reach); }
  const v128_t LEAST = SPLAT(1e-14f), LOW = SPLAT(lift);
  for (uint32_t j = 0; j < count; j++) {
    const uint32_t t = s->near[j];
    const float e1x = s->one[0][t], e1y = s->one[1][t], e1z = s->one[2][t], e2x = s->other[0][t], e2y = s->other[1][t], e2z = s->other[2][t];
    const float sx = ox - s->corner[0][t], sy = oy - s->corner[1][t], sz = oz - s->corner[2][t];
    const float qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, far = e2x * qx + e2y * qy + e2z * qz, side = far < 0 ? -1 : 1;
    const v128_t reached = SPLAT(far * side);
    const v128_t gx = SPLAT((e2y * e1z - e2z * e1y) * side), gy = SPLAT((e2z * e1x - e2x * e1z) * side), gz = SPLAT((e2x * e1y - e2y * e1x) * side);
    const v128_t px = SPLAT((e2y * sz - e2z * sy) * side), py = SPLAT((e2z * sx - e2x * sz) * side), pz = SPLAT((e2x * sy - e2y * sx) * side);
    const v128_t rx = SPLAT(qx * side), ry = SPLAT(qy * side), rz = SPLAT(qz * side);
    for (int l = 0; l < LANES; l++) {
      const v128_t det = DOT(DX[l], DY[l], DZ[l], gx, gy, gz), bu = DOT(DX[l], DY[l], DZ[l], px, py, pz), bv = DOT(DX[l], DY[l], DZ[l], rx, ry, rz);
      const v128_t isAhead = AND3(wasm_f32x4_ge(det, LEAST), wasm_f32x4_lt(reached, MUL(nearest[l], det)), wasm_f32x4_gt(reached, MUL(LOW, det)));
      const v128_t isInside = AND3(wasm_f32x4_ge(bu, ZERO), wasm_f32x4_ge(bv, ZERO), wasm_f32x4_le(ADD(bu, bv), det)), isHit = wasm_v128_and(isAhead, isInside);
      if (wasm_v128_any_true(isHit)) nearest[l] = wasm_v128_bitselect(wasm_f32x4_div(reached, det), nearest[l], isHit);
    }
  }
  float open = 0;
  for (int l = 0; l < LANES; l++) {
    float lanes[4];
    wasm_v128_store(lanes, nearest[l]);
    open += lanes[0] + lanes[1] + lanes[2] + lanes[3];
  }
  return open / (RAYS * reach);
}

EXPORT(occlusion) void occlusion(const float *P, const float *N, uint32_t count, const uint32_t *T, uint32_t triangles, const float *rays, float reach, float *out) {
  for (uint32_t v = 0; v < count; v++) out[v] = 1;
  const Grid grid = gridOver(P, count, P, 0, reach);
  Table cells = tableFor(triangles * 2);
  uint32_t held = 0;
  for (uint32_t t = 0; t < triangles; t++) {
    int low[3], high[3];
    cellsOfTriangle(P, T, t, reach, low, high);
    for (int z = low[2]; z <= high[2]; z++) for (int y = low[1]; y <= high[1]; y++) for (int x = low[0]; x <= high[0]; x++) { added(&cells, keyOf(&grid, x, y, z)); held++; }
  }
  uint32_t *starts = reserve((cells.count + 2) * 4), *listed = reserve(held * 4);
  __builtin_memset(starts, 0, (cells.count + 2) * 4);
  for (int pass = 0; pass < 2; pass++) {
    for (uint32_t t = 0; t < triangles; t++) {
      int low[3], high[3];
      cellsOfTriangle(P, T, t, reach, low, high);
      for (int z = low[2]; z <= high[2]; z++) for (int y = low[1]; y <= high[1]; y++) for (int x = low[0]; x <= high[0]; x++) {
        const uint32_t cell = found(&cells, keyOf(&grid, x, y, z));
        if (pass) listed[starts[cell + 1]++] = t;
        else starts[cell + 2]++;
      }
    }
    if (!pass) for (uint32_t c = 2; c < cells.count + 2; c++) starts[c] += starts[c - 1];
  }

  uint32_t *next = reserve(count * 4), *same = reserve(count * 4), *twins = reserve(count * 4);
  uint8_t *seen = reserve(count);
  __builtin_memset(seen, 0, count);
  uint32_t twinned = 0, size = 16;
  while (size < count * 2) size *= 2;
  __builtin_memset(twins, 0xff, count * 4);
  uint32_t *known = reserve(size * 4);
  __builtin_memset(known, 0xff, size * 4);
  Table homes = tableFor(count / 4 + 16);
  uint32_t *heads = reserve((count + 1) * 4);
  for (uint32_t i = 0; i < triangles * 3; i++) {
    const uint32_t v = T[i];
    if (seen[v]) continue;
    seen[v] = 1;
    const float p[6] = { P[v * 3] + 0.0f, P[v * 3 + 1] + 0.0f, P[v * 3 + 2] + 0.0f, N[v * 3] + 0.0f, N[v * 3 + 1] + 0.0f, N[v * 3 + 2] + 0.0f };
    uint32_t words[6], hash = 2166136261u;
    __builtin_memcpy(words, p, 24);
    for (int k = 0; k < 6; k++) { hash = (hash ^ words[k]) * 16777619u; hash ^= hash >> 15; }
    uint32_t at = hash & (size - 1), twin = NONE;
    for (; known[at] != NONE; at = (at + 1) & (size - 1)) {
      const uint32_t w = known[at];
      if (P[w * 3] == p[0] && P[w * 3 + 1] == p[1] && P[w * 3 + 2] == p[2] && N[w * 3] == p[3] && N[w * 3 + 1] == p[4] && N[w * 3 + 2] == p[5]) { twin = w; break; }
    }
    if (twin != NONE) { same[twinned] = twin; twins[twinned++] = v; continue; }
    known[at] = v;
    const float lift = reach * LIFT;
    const uint32_t before = homes.count, home = added(&homes, keyOf(&grid, cellOf(p[0] + p[3] * lift, reach), cellOf(p[1] + p[4] * lift, reach), cellOf(p[2] + p[5] * lift, reach)));
    next[v] = home == before ? NONE : heads[home];
    heads[home] = v;
  }

  Shading shading;
  __builtin_memcpy(shading.ray, rays, sizeof(shading.ray));
  const uint32_t room = (triangles + 4) * 4;
  for (int a = 0; a < 6; a++) shading.box[a] = reserve(room);
  for (int a = 0; a < 3; a++) { shading.corner[a] = reserve(room); shading.one[a] = reserve(room); shading.other[a] = reserve(room); }
  shading.near = reserve(room);
  uint32_t *stamps = reserve(room);
  __builtin_memset(stamps, 0xff, room);
  for (uint32_t home = 0; home < homes.count; home++) {
    const uint32_t first = heads[home];
    const float lift = reach * LIFT;
    int middle[3];
    for (int a = 0; a < 3; a++) middle[a] = cellOf(P[first * 3 + a] + N[first * 3 + a] * lift, reach);
    uint32_t around = 0;
    for (int z = middle[2] - 1; z <= middle[2] + 1; z++) for (int y = middle[1] - 1; y <= middle[1] + 1; y++) for (int x = middle[0] - 1; x <= middle[0] + 1; x++) {
      const uint32_t cell = found(&cells, keyOf(&grid, x, y, z));
      if (cell == NONE) continue;
      for (uint32_t i = starts[cell]; i < starts[cell + 1]; i++) {
        const uint32_t t = listed[i];
        if (stamps[t] == home) continue;
        stamps[t] = home;
        const float *p = P + T[t * 3] * 3, *q = P + T[t * 3 + 1] * 3, *r = P + T[t * 3 + 2] * 3;
        for (int a = 0; a < 3; a++) {
          shading.box[a][around] = MIN(p[a], MIN(q[a], r[a]));
          shading.box[a + 3][around] = MAX(p[a], MAX(q[a], r[a]));
          shading.corner[a][around] = p[a];
          shading.one[a][around] = q[a] - p[a];
          shading.other[a][around] = r[a] - p[a];
        }
        around++;
      }
    }
    for (uint32_t v = first; v != NONE; v = next[v]) out[v] = shadeOf(&shading, around, P + v * 3, N + v * 3, reach);
  }
  for (uint32_t i = 0; i < twinned; i++) out[twins[i]] = out[same[i]];
}

EXPORT(carried) void carried(const float *P, const float *N, const int32_t *regions, uint32_t count, const float *FP, const float *FN, const int32_t *finer, const float *shade, uint32_t others, float reach, float *out) {
  const Grid grid = gridOver(FP, others, P, count, reach);
  Table cells = tableFor(others / 4 + 16);
  uint32_t *own = reserve(others * 4);
  for (uint32_t v = 0; v < others; v++) own[v] = finer[v] < 0 ? NONE : added(&cells, keyOf(&grid, cellOf(FP[v * 3], reach), cellOf(FP[v * 3 + 1], reach), cellOf(FP[v * 3 + 2], reach)));
  uint32_t *starts = reserve((cells.count + 2) * 4), *listed = reserve(others * 4);
  __builtin_memset(starts, 0, (cells.count + 2) * 4);
  for (uint32_t v = 0; v < others; v++) if (own[v] != NONE) starts[own[v] + 2]++;
  for (uint32_t c = 2; c < cells.count + 2; c++) starts[c] += starts[c - 1];
  for (uint32_t v = 0; v < others; v++) if (own[v] != NONE) listed[starts[own[v] + 1]++] = v;
  for (uint32_t v = 0; v < count; v++) {
    out[v] = 1;
    if (regions[v] < 0) continue;
    const float *p = P + v * 3, *n = N + v * 3;
    const int cx = cellOf(p[0], reach), cy = cellOf(p[1], reach), cz = cellOf(p[2], reach);
    uint32_t facing = NONE, any = NONE;
    float facingAt = INFINITY, anyAt = INFINITY;
    for (int ring = 1; ring <= RINGS && any == NONE; ring++) for (int x = cx - ring; x <= cx + ring; x++) for (int y = cy - ring; y <= cy + ring; y++) for (int z = cz - ring; z <= cz + ring; z++) {
      if (ring > 1 && x > cx - ring && x < cx + ring && y > cy - ring && y < cy + ring && z > cz - ring && z < cz + ring) continue;
      const uint32_t cell = found(&cells, keyOf(&grid, x, y, z));
      if (cell == NONE) continue;
      for (uint32_t i = starts[cell]; i < starts[cell + 1]; i++) {
        const uint32_t f = listed[i];
        if (finer[f] != regions[v]) continue;
        const float dx = FP[f * 3] - p[0], dy = FP[f * 3 + 1] - p[1], dz = FP[f * 3 + 2] - p[2], d = dx * dx + dy * dy + dz * dz;
        if (d < anyAt) { anyAt = d; any = f; }
        if (d < facingAt && FN[f * 3] * n[0] + FN[f * 3 + 1] * n[1] + FN[f * 3 + 2] * n[2] >= SAME_SIDE) { facingAt = d; facing = f; }
      }
    }
    if (any != NONE) out[v] = shade[facing != NONE ? facing : any];
  }
}
