#include "kernel.h"

#define PAGE 65536u
#define ALIGNED 16u

extern unsigned char __heap_base;
static uint32_t top = 0;

EXPORT(release) void release(void) { top = 0; }

EXPORT(reserve) void *reserve(uint32_t bytes) {
  if (!top) top = ((uint32_t)&__heap_base + ALIGNED - 1) & ~(ALIGNED - 1);
  const uint32_t at = top, end = at + ((bytes + ALIGNED - 1) & ~(ALIGNED - 1)), held = (uint32_t)__builtin_wasm_memory_size(0) * PAGE;
  if (end > held && __builtin_wasm_memory_grow(0, (end - held + PAGE - 1) / PAGE) == -1u) __builtin_trap();
  top = end;
  return (void *)at;
}
