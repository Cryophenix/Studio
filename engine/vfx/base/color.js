/**
 * Vendored from LinearAbiltyCastingThreeJS (MIT, Copyright (c) 2026
 * mohamedachrefelouafi) — utils/color.js.
 * Unmodified.
 * See ATTRIBUTION.md.
 */
import { Color } from 'three';

const cache = new Map();

export function getColor(hex) {
  let c = cache.get(hex);
  if (!c) {
    c = new Color(hex);
    cache.set(hex, c);
  }
  return c;
}

export function copyColor(target, hex) {
  target.copy(getColor(hex));
  return target;
}

export function makeColor(hex) {
  return getColor(hex).clone();
}
