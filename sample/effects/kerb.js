const FACES = [
  { normal: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { normal: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { normal: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { normal: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

function bounds(meshes) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of meshes) for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) {
    low[k] = Math.min(low[k], positions[i + k]);
    high[k] = Math.max(high[k], positions[i + k]);
  }
  return { low, high };
}

export default {
  build({ meshes }, { width, height }) {
    const floor = meshes.filter((mesh) => mesh.layer === 'floor');
    if (!floor.length) return [];
    const { low, high } = bounds(floor), top = high[1];
    const strips = [
      [low[0] - width, low[0], low[2] - width, high[2] + width],
      [high[0], high[0] + width, low[2] - width, high[2] + width],
      [low[0], high[0], low[2] - width, low[2]],
      [low[0], high[0], high[2], high[2] + width],
    ];
    const positions = [], normals = [], indices = [];
    for (const [x0, x1, z0, z1] of strips) {
      for (const { normal, corners } of FACES) {
        const base = positions.length / 3;
        for (const [a, b, c] of corners) {
          positions.push(a ? x1 : x0, b ? top + height : low[1], c ? z1 : z0);
          normals.push(...normal);
        }
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    return [{ name: 'court-kerb', material: { colour: '#9a8f80', roughness: 0.8, metalness: 0 }, positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices) }];
  },
};
