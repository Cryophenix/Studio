#include "kernel.h"

#define EDGE 1e-6f
#define FLAT 1e-9f

static const float FOUR[4] = { 0, 1, 2, 3 };

typedef struct { float weight, slope; } Side;

static int isNarrowed(Side side, float *from, float *to) {
  if (side.slope > 0) *from = MAX(*from, (-EDGE - side.weight) / side.slope);
  else if (side.slope < 0) *to = MIN(*to, (-EDGE - side.weight) / side.slope);
  else return side.weight >= -EDGE;
  return 1;
}

EXPORT(cleared) void cleared(float *map, uint32_t texels) {
  for (uint32_t i = 0; i < texels; i++) map[i] = -INFINITY;
}

EXPORT(drawn) void drawn(float *map, int width, int height, const float *view, const float *points, uint32_t count, const uint32_t *triangles, uint32_t corners, float *projected) {
  const v128_t X = wasm_v128_load(view), Y = wasm_v128_load(view + 4), Z = wasm_v128_load(view + 8), W = wasm_v128_load(view + 12);
  for (uint32_t i = 0; i < count; i++) {
    const float *at = points + i * 3;
    float *to = projected + i * 4;
    wasm_v128_store(to, ADD(ADD(MUL(X, SPLAT(at[0])), MUL(Y, SPLAT(at[1]))), ADD(MUL(Z, SPLAT(at[2])), W)));
    if (to[0] < 0 || to[1] < 0 || to[0] >= width || to[1] >= height) continue;
    float *texel = map + (int)to[1] * width + (int)to[0];
    if (to[2] > *texel) *texel = to[2];
  }
  for (uint32_t t = 0; t < corners; t += 3) {
    const float *a = projected + triangles[t] * 4, *b = projected + triangles[t + 1] * 4, *c = projected + triangles[t + 2] * 4;
    const float area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (area < FLAT) continue;
    const int left = (int)__builtin_ceilf(MAX(0, MIN(a[0], MIN(b[0], c[0])) - 0.5f)), right = (int)__builtin_floorf(MIN((float)width - 1, MAX(a[0], MAX(b[0], c[0])) - 0.5f));
    if (left > right) continue;
    const int bottom = (int)__builtin_ceilf(MAX(0, MIN(a[1], MIN(b[1], c[1])) - 0.5f)), top = (int)__builtin_floorf(MIN((float)height - 1, MAX(a[1], MAX(b[1], c[1])) - 0.5f));
    if (bottom > top) continue;
    const float inverse = 1 / area, x = left + 0.5f, s0 = (b[1] - c[1]) * inverse, s1 = (c[1] - a[1]) * inverse, s2 = -s0 - s1, along = s0 * a[2] + s1 * b[2] + s2 * c[2];
    const v128_t STEPS = MUL(wasm_v128_load(FOUR), SPLAT(along)), STRIDE = SPLAT(along * 4);
    for (int row = bottom; row <= top; row++) {
      const float y = row + 0.5f, w0 = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) * inverse, w1 = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) * inverse, w2 = 1 - w0 - w1;
      float from = 0, to = right - left;
      if (!isNarrowed((Side){ w0, s0 }, &from, &to) || !isNarrowed((Side){ w1, s1 }, &from, &to) || !isNarrowed((Side){ w2, s2 }, &from, &to) || from > to) continue;
      const int first = (int)__builtin_ceilf(from), last = (int)to;
      float *texel = map + row * width + left + first, *end = map + row * width + left + last;
      const float depth = w0 * a[2] + w1 * b[2] + w2 * c[2] + along * first;
      v128_t D = ADD(SPLAT(depth), STEPS);
      for (; texel + 3 <= end; texel += 4, D = ADD(D, STRIDE)) wasm_v128_store(texel, wasm_f32x4_pmax(wasm_v128_load(texel), D));
      float rest[4];
      wasm_v128_store(rest, D);
      for (int k = 0; texel <= end; texel++, k++) if (rest[k] > *texel) *texel = rest[k];
    }
  }
}

EXPORT(lit) void lit(const float *map, int width, int height, const float *view, const float *box, float bias, int by, uint8_t *seen) {
  const float cell = box[6], x = box[0] + 0.5f * cell, stepU = view[0] * cell, stepD = view[2] * cell;
  const int nx = (int)box[3], ny = (int)box[4], nz = (int)box[5];
  const v128_t STEPS = wasm_v128_load(FOUR), U = SPLAT(stepU), D = SPLAT(stepD);
  for (int j = 0; j < ny; j++) for (int k = 0; k < nz; k++) {
    const float y = box[1] + (j + 0.5f) * cell, z = box[2] + (k + 0.5f) * cell, up = x * view[1] + y * view[5] + z * view[9] + view[13];
    if (up < 0 || up >= height) continue;
    const float p = x * view[0] + y * view[4] + z * view[8] + view[12], depth = x * view[2] + y * view[6] + z * view[10] + view[14] + bias;
    const float *row = map + (int)up * width;
    uint8_t *out = seen + ((uint32_t)j * nz + k) * nx;
    int from = MAX(0, (int)__builtin_ceilf(MAX(-1e6f, -p / stepU)) - 1), to = MIN(nx, (int)__builtin_ceilf(MIN(1e6f, (width - p) / stepU)) + 1);
    while (from < to && p + from * stepU < 0) from++;
    while (from < to && p + (to - 1) * stepU >= width) to--;
    int i = from;
    for (; i + 4 <= to; i += 4) {
      const v128_t I = ADD(SPLAT((float)i), STEPS), at = wasm_i32x4_trunc_sat_f32x4(ADD(SPLAT(p), MUL(I, U)));
      v128_t held = wasm_v128_load32_zero(row + wasm_i32x4_extract_lane(at, 0));
      held = wasm_v128_load32_lane(row + wasm_i32x4_extract_lane(at, 1), held, 1);
      held = wasm_v128_load32_lane(row + wasm_i32x4_extract_lane(at, 2), held, 2);
      held = wasm_v128_load32_lane(row + wasm_i32x4_extract_lane(at, 3), held, 3);
      const v128_t isLit = wasm_f32x4_ge(ADD(SPLAT(depth), MUL(I, D)), held), words = wasm_v128_and(isLit, wasm_i32x4_splat(by)), halves = wasm_i16x8_narrow_i32x4(words, words), bytes = wasm_i8x16_narrow_i16x8(halves, halves);
      wasm_v128_store32_lane(out + i, wasm_i8x16_add(bytes, wasm_v128_load32_zero(out + i)), 0);
    }
    for (; i < to; i++) if (depth + i * stepD >= row[(int)(p + i * stepU)]) out[i] += by;
  }
}
