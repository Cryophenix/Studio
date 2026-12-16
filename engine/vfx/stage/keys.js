import { Euler, MathUtils, Quaternion } from 'three';

export const FPS = 60;
const FRAME_ROUNDING = 1e-3;

export const WHO = ['a', 'b'];
export const JOINS = ['cut', 'fade'];
export const ELBOWS = { down: [0, -1, 0], back: [0, 0, -1], out: [1, 0, 0], up: [0, 1, 0] };
export const KNEES = { front: [0, 0, 1], out: [1, 0, 0], in: [-1, 0, 0] };
export const POINTS = ['head', 'chest', 'hips', 'handL', 'handR', 'footL', 'footR', 'ground', 'bladeTip', 'bladeBase'];
export const EASES = {
  linear: (u) => u,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  inout: (u) => u * u * (3 - 2 * u),
  step: (u) => (u < 1 ? 0 : 1),
};

export const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
export const lerp = (from, to, amount) => from + (to - from) * amount;
export const lerp3 = (from, to, amount) => from.map((value, n) => lerp(value, to[n], amount));
export const smooth = (low, high, value) => {
  if (high <= low) return value < high ? 0 : 1;
  const u = clamp((value - low) / (high - low), 0, 1);
  return u * u * (3 - 2 * u);
};
export const radians = MathUtils.degToRad;
export const frameOf = (seconds) => Math.floor(seconds * FPS + FRAME_ROUNDING);

export function between(keys, f) {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].f <= f) i += 1;
  const before = keys[i], after = keys[i + 1];
  if (!after || f <= before.f) return { before, after: before, amount: 0 };
  const ease = EASES[after.ease] ?? EASES.linear;
  return { before, after, amount: ease((f - before.f) / (after.f - before.f)) };
}

export function chance(seed, index) {
  // a 32 bit integer hash (murmur3's finalizer) of the pair, mapped to [0, 1)
  let n = Math.imul(seed + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index + 0x7f4a7c15, 0xc2b2ae35);
  n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

export function turnOf([pitch, yaw, roll]) {
  return new Quaternion().setFromEuler(new Euler(radians(pitch), radians(yaw), radians(-roll), 'YXZ'));
}
