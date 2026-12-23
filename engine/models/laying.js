import { rng } from '../render/kit.js';

export const turned = (turn, x, y) => [[x, y], [-y, x], [-x, -y], [y, -x]][turn];

export function saltOf(name) {
  let h = 0;
  for (const c of name) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return h % 997;
}

export const cutOf = ({ rows, columns, stagger = 0, margin = 0 }) => ({ rows, columns, stagger, margin });

export function slabCuts(positions, seeds, given, tile, salt) {
  const { rows, columns, stagger, margin } = cutOf(given), count = positions.length / 3;
  const cut = new Float32Array(count * 4), turn = new Float32Array(count), pieces = new Map();
  for (let v = 0; v < count; v++) {
    const seed = Math.round(seeds[v]);
    if (!seed) continue;
    if (!pieces.has(seed)) pieces.set(seed, []);
    pieces.get(seed).push(v);
  }
  for (const [seed, points] of pieces) {
    const random = rng(seed * 7919 + salt), quarter = Math.floor(random() * 4);
    const low = [Infinity, Infinity], high = [-Infinity, -Infinity];
    for (const v of points) {
      const at = turned(quarter, positions[v * 3], positions[v * 3 + 2]);
      for (let a = 0; a < 2; a++) {
        low[a] = Math.min(low[a], at[a]);
        high[a] = Math.max(high[a], at[a]);
      }
    }
    const row = Math.floor(random() * rows), column = Math.floor(random() * columns), wide = 1 / columns, tall = 1 / rows;
    const u = (column + (row % 2) * stagger + margin) * wide + random() * Math.max(0, wide * (1 - 2 * margin) - (high[0] - low[0]) / tile.x);
    const w = (row + margin) * tall + random() * Math.max(0, tall * (1 - 2 * margin) - (high[1] - low[1]) / tile.y);
    for (const v of points) {
      cut.set([low[0], low[1], u, w], v * 4);
      turn[v] = quarter + 1;
    }
  }
  return { cut, turn, slabs: pieces.size };
}

export function vertexMean(colourLists) {
  const sum = [0, 0, 0];
  let count = 0;
  for (const { values, width } of colourLists) {
    for (let i = 0; i + 2 < values.length; i += width) {
      for (let a = 0; a < 3; a++) sum[a] += values[i + a];
      count++;
    }
  }
  return count ? sum.map((v) => Math.max(v / count, 1e-3)) : null;
}
