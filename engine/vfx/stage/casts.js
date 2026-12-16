import { dimAt, flashAt, shakeOffset } from '../timeline.js';

export const flashOver = (t, zeros, settings) => zeros.reduce((sum, zero) => sum + flashAt(t - zero, settings), 0);

export const dimOver = (t, zeros, settings) => Math.max(...zeros.map((zero) => dimAt(t - zero, settings)));

export function shakeOver(t, zeros, settings) {
  let x = 0, y = 0;
  for (const zero of zeros) {
    const shake = shakeOffset(t - zero, settings);
    x += shake.x;
    y += shake.y;
  }
  return { x, y };
}
