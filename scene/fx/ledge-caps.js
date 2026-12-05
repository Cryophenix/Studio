import { hash2 } from '../../render/kit.js';

const LIFT = 0.002;
const mm = (v) => Math.round(v * 1000);

function upward(position, indices, t, up, least) {
  const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
  const u = [0, 1, 2].map((k) => position[b + k] - position[a + k]), v = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], twice = Math.hypot(...n);
  if (!twice || (n[0] * up[0] + n[1] * up[1] + n[2] * up[2]) / twice < least) return null;
  return { corners: [a, b, c].map((at) => [position[at], position[at + 1], position[at + 2]]), area: twice / 2 };
}

function addCap(out, corners, up, thickness, inset) {
  const centre = [0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3);
  const shrunk = corners.map((p) => {
    const reach = Math.hypot(...[0, 1, 2].map((k) => p[k] - centre[k])) || 1, keep = Math.max(0, 1 - inset / reach);
    return [0, 1, 2].map((k) => centre[k] + (p[k] - centre[k]) * keep);
  });
  const low = shrunk.map((p) => p.map((v, k) => v + up[k] * LIFT)), high = shrunk.map((p) => p.map((v, k) => v + up[k] * (LIFT + thickness)));
  const face = (points) => {
    const base = out.positions.length / 3;
    const u = [0, 1, 2].map((k) => points[1][k] - points[0][k]), v = [0, 1, 2].map((k) => points[2][k] - points[0][k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], length = Math.hypot(...n) || 1;
    for (const p of points) {
      out.positions.push(...p);
      out.normals.push(...n.map((x) => x / length));
    }
    for (let k = 1; k + 1 < points.length; k++) out.indices.push(base, base + k, base + k + 1);
  };
  face(high);
  for (let k = 0; k < 3; k++) {
    const next = (k + 1) % 3;
    face([low[k], low[next], high[next], high[k]]);
  }
}

export default {
  build({ meshes, up, seed = 1 }, params) {
    const least = Math.cos((params.steepest * Math.PI) / 180), out = { positions: [], normals: [], indices: [] };
    for (const { positions, indices } of meshes) {
      for (let t = 0; t < indices.length; t += 3) {
        const found = upward(positions, indices, t, up, least);
        if (!found || found.area < params.smallest) continue;
        const [p] = found.corners;
        if (hash2(mm(p[0]) + mm(p[1]) * 7, mm(p[2]), seed) > params.coverage) continue;
        const thickness = params.thickness * (1 - params.variation / 2 + params.variation * hash2(mm(p[2]), mm(p[0]), seed + 1));
        addCap(out, found.corners, up, thickness, params.inset);
      }
    }
    if (!out.indices.length) return [];
    return [{ name: 'ledge-caps', material: { colour: params.colour, roughness: params.roughness, metalness: 0 }, positions: Float32Array.from(out.positions), normals: Float32Array.from(out.normals), indices: Uint32Array.from(out.indices) }];
  },
};
