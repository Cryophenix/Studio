import { dimAt, flashAt, ofCast, shakeOffset } from '../timeline.js';

const castsOf = (zeros, settings) => zeros.map((zero, cast) => [zero, ofCast(settings, cast === zeros.length - 1)]);

export const flashOver = (t, zeros, settings) => castsOf(zeros, settings).reduce((sum, [zero, own]) => sum + flashAt(t - zero, own), 0);

export const dimOver = (t, zeros, settings) => Math.max(...castsOf(zeros, settings).map(([zero, own]) => dimAt(t - zero, own)));

export function shakeOver(t, zeros, settings) {
  let x = 0, y = 0;
  for (const [zero, own] of castsOf(zeros, settings)) {
    const shake = shakeOffset(t - zero, own);
    x += shake.x;
    y += shake.y;
  }
  return { x, y };
}
