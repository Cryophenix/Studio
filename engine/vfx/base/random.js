const GOLDEN_STEP = 0x6d2b79f5;
const TWO_TO_32 = 4294967296;

let state = 1;

export function seedRandom(seed) {
  state = Math.floor(seed) >>> 0;
}

export function random() {
  // mulberry32: one 32-bit state, stepped by a constant and mixed by two multiply-and-shift rounds
  state = (state + GOLDEN_STEP) >>> 0;
  let mixed = Math.imul(state ^ (state >>> 15), state | 1);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
  return ((mixed ^ (mixed >>> 14)) >>> 0) / TWO_TO_32;
}
