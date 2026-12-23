import { creatingTerrain } from '../../pages/scene/terrain.js';

const SLICE_MS = 4;
const SIDE = { least: 0.5, most: 3, trianglesACell: 200 };
const FREE = 1;

function placedSolid({ positions, indices, wet }, { at, turn, scale }) {
  const angle = (-turn * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle), placed = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] * scale[0], z = positions[i + 2] * scale[2];
    placed[i] = at[0] + x * cos + z * sin;
    placed[i + 1] = at[1] + positions[i + 1] * scale[1];
    placed[i + 2] = at[2] - x * sin + z * cos;
  }
  return { position: placed, index: indices, water: Boolean(wet?.[0]) };
}

function sourcesOf({ positions, indices, wet }) {
  const dry = [], under = [];
  for (let t = 0; t < indices.length; t += 3) (wet[indices[t]] ? under : dry).push(indices[t], indices[t + 1], indices[t + 2]);
  return [{ position: positions, index: dry, water: false }, { position: positions, index: under, water: true }].filter(({ index }) => index.length);
}

function sideFor(sources) {
  let triangles = 0;
  const low = [Infinity, Infinity], high = [-Infinity, -Infinity];
  for (const { position, index } of sources) {
    triangles += index.length / 3;
    for (let i = 0; i < position.length; i += 3) [position[i], position[i + 2]].forEach((v, k) => {
      if (v < low[k]) low[k] = v;
      if (v > high[k]) high[k] = v;
    });
  }
  return Math.min(SIDE.most, Math.max(SIDE.least, Math.sqrt(((high[0] - low[0]) * (high[1] - low[1]) * SIDE.trianglesACell) / Math.max(1, triangles))));
}

export function createWalking({ grounds = [] } = {}) {
  const terrains = new Map(), building = [];
  const terrain = {
    wet: false,
    wallAlong: [0, 0],
    floor(x, y, top) {
      let best = NaN;
      terrain.wet = false;
      for (const one of terrains.values()) {
        const height = one.floor(x, y, top);
        if (Number.isNaN(height) || height <= best) continue;
        best = height;
        terrain.wet = one.wet;
      }
      return best;
    },
    hit(x0, y0, x1, y1, height) {
      let nearest = FREE;
      for (const one of terrains.values()) {
        const { minX, minY, maxX, maxY } = one.bounds;
        if (Math.max(x0, x1) < minX || Math.min(x0, x1) > maxX || Math.max(y0, y1) < minY || Math.min(y0, y1) > maxY) continue;
        const share = one.hit(x0, y0, x1, y1, height);
        if (share >= nearest) continue;
        nearest = share;
        [terrain.wallAlong[0], terrain.wallAlong[1]] = one.wallAlong;
      }
      return nearest;
    },
  };

  const add = (key, sources) => { if (sources.length) building.push({ key, work: creatingTerrain(sources, sideFor(sources)) }); };
  grounds.forEach((ground, k) => add(`ground/${k}`, [ground]));

  return {
    terrain,
    stand(key, solid, pieces, bodyOf) {
      add(key, [...(solid ? sourcesOf(solid) : []), ...pieces.flatMap((piece) => {
        const body = bodyOf(piece.model);
        return body ? [placedSolid(body, piece)] : [];
      })]);
    },
    tick() {
      const until = performance.now() + SLICE_MS;
      while (building.length && performance.now() < until) {
        const { key, work } = building[0], step = work.next();
        if (!step.done) continue;
        terrains.set(key, step.value);
        building.shift();
      }
      return building.length > 0;
    },
    ready: () => !building.length,
  };
}
