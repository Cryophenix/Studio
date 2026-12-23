#include <stdint.h>
#include <wasm_simd128.h>

#define EXPORT(name) __attribute__((export_name(#name)))
#define INFINITY __builtin_inff()
#define NONE 0xffffffffu
#define MIN(a, b) ((a) < (b) ? (a) : (b))
#define MAX(a, b) ((a) > (b) ? (a) : (b))
#define SPLAT(v) wasm_f32x4_splat(v)
#define ADD(a, b) wasm_f32x4_add(a, b)
#define SUB(a, b) wasm_f32x4_sub(a, b)
#define MUL(a, b) wasm_f32x4_mul(a, b)
#define DOT(ax, ay, az, bx, by, bz) ADD(ADD(MUL(ax, bx), MUL(ay, by)), MUL(az, bz))
#define AND3(a, b, c) wasm_v128_and(a, wasm_v128_and(b, c))

void *reserve(uint32_t bytes);
