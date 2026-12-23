#include "kernel.h"

#define DEEPEST 64
#define LANES 4
#define ROUND 1e-5f
#define FLAT 1e-12f

typedef struct { v128_t o[3], d[3], over[3], near; } Packet;

static v128_t entered(const Packet *p, const float *box) {
  v128_t enter = SPLAT(0), leave = p->near;
  for (int a = 0; a < 3; a++) {
    const v128_t low = MUL(SUB(SPLAT(box[a]), p->o[a]), p->over[a]), high = MUL(SUB(SPLAT(box[a + 3]), p->o[a]), p->over[a]);
    enter = wasm_f32x4_max(enter, wasm_f32x4_pmin(low, high));
    leave = wasm_f32x4_min(leave, wasm_f32x4_pmax(low, high));
  }
  return wasm_v128_bitselect(enter, SPLAT(INFINITY), wasm_f32x4_le(enter, MUL(leave, SPLAT(1 + ROUND))));
}

static float nearestOf(v128_t enter) {
  const v128_t two = wasm_f32x4_pmin(enter, wasm_i32x4_shuffle(enter, enter, 2, 3, 0, 1)), one = wasm_f32x4_pmin(two, wasm_i32x4_shuffle(two, two, 1, 0, 3, 2));
  return wasm_f32x4_extract_lane(one, 0);
}

static v128_t crossed(Packet *p, const float *c, uint32_t t, v128_t hits) {
  const v128_t ux = SPLAT(c[3] - c[0]), uy = SPLAT(c[4] - c[1]), uz = SPLAT(c[5] - c[2]), vx = SPLAT(c[6] - c[0]), vy = SPLAT(c[7] - c[1]), vz = SPLAT(c[8] - c[2]);
  const v128_t px = SUB(MUL(p->d[1], vz), MUL(p->d[2], vy)), py = SUB(MUL(p->d[2], vx), MUL(p->d[0], vz)), pz = SUB(MUL(p->d[0], vy), MUL(p->d[1], vx)), det = DOT(ux, uy, uz, px, py, pz), over = wasm_f32x4_div(SPLAT(1), det);
  const v128_t sx = SUB(p->o[0], SPLAT(c[0])), sy = SUB(p->o[1], SPLAT(c[1])), sz = SUB(p->o[2], SPLAT(c[2])), u = MUL(DOT(sx, sy, sz, px, py, pz), over);
  const v128_t qx = SUB(MUL(sy, uz), MUL(sz, uy)), qy = SUB(MUL(sz, ux), MUL(sx, uz)), qz = SUB(MUL(sx, uy), MUL(sy, ux)), v = MUL(DOT(p->d[0], p->d[1], p->d[2], qx, qy, qz), over), far = MUL(DOT(vx, vy, vz, qx, qy, qz), over);
  const v128_t isInside = AND3(wasm_f32x4_ge(u, SPLAT(0)), wasm_f32x4_ge(v, SPLAT(0)), wasm_f32x4_le(ADD(u, v), SPLAT(1)));
  const v128_t isHit = AND3(isInside, wasm_f32x4_ge(wasm_f32x4_abs(det), SPLAT(FLAT)), wasm_v128_and(wasm_f32x4_gt(far, SPLAT(0)), wasm_f32x4_lt(far, p->near)));
  p->near = wasm_v128_bitselect(far, p->near, isHit);
  return wasm_v128_bitselect(wasm_i32x4_splat((int32_t)t), hits, isHit);
}

EXPORT(casts) void casts(const float *boxes, const int32_t *links, uint32_t nodes, const float *corners, const float *rays, uint32_t count, float farthest, uint32_t any, int32_t *hits, float *far) {
  for (uint32_t first = 0; first < count; first += LANES) {
    Packet p;
    for (int k = 0; k < 3; k++) {
      float from[LANES], way[LANES];
      for (uint32_t l = 0; l < LANES; l++) {
        const float *ray = rays + MIN(first + l, count - 1) * 6;
        from[l] = ray[k];
        way[l] = ray[k + 3] == 0 ? 1e-20f : ray[k + 3];
      }
      p.o[k] = wasm_v128_load(from);
      p.d[k] = wasm_v128_load(way);
      p.over[k] = wasm_f32x4_div(SPLAT(1), p.d[k]);
    }
    p.near = SPLAT(farthest);
    v128_t hit = wasm_i32x4_splat(-1);
    int32_t stack[DEEPEST];
    float reached[DEEPEST];
    int depth = 0;
    if (nodes) { stack[0] = 0; reached[depth++] = nearestOf(entered(&p, boxes)); }
    while (depth) {
      const int32_t node = stack[--depth], link = links[node * 2];
      if (reached[depth] == INFINITY || !wasm_v128_any_true(wasm_f32x4_le(SPLAT(reached[depth]), p.near))) continue;
      if (link >= 0) {
        const float one = nearestOf(entered(&p, boxes + (node + 1) * 6)), other = nearestOf(entered(&p, boxes + link * 6));
        const int isNearer = one <= other;
        const float last = isNearer ? other : one, next = isNearer ? one : other;
        if (last < INFINITY) { reached[depth] = last; stack[depth++] = isNearer ? link : node + 1; }
        if (next < INFINITY) { reached[depth] = next; stack[depth++] = isNearer ? node + 1 : link; }
        continue;
      }
      for (int32_t t = -link - 1, end = links[node * 2 + 1]; t < end; t++) hit = crossed(&p, corners + t * 9, (uint32_t)t, hit);
      if (any) {
        p.near = wasm_v128_bitselect(p.near, SPLAT(-1), wasm_i32x4_lt(hit, wasm_i32x4_splat(0)));
        if (wasm_i32x4_all_true(wasm_i32x4_ge(hit, wasm_i32x4_splat(0)))) break;
      }
    }
    int32_t found[LANES];
    float at[LANES];
    wasm_v128_store(found, hit);
    wasm_v128_store(at, p.near);
    for (uint32_t l = 0; l < LANES && first + l < count; l++) { hits[first + l] = found[l]; far[first + l] = at[l]; }
  }
}
