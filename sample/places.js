const STONE = { colour: '#a39a8c', roughness: 0.85, metalness: 0 };
const SLAB = { colour: '#8d8679', roughness: 0.7, metalness: 0 };
const PAVILION = { x: [0.3, 3.6], y: [3.2, 5.2], slab: 0.25, wall: 0.25, height: 2.4, door: { width: 0.9, height: 2 } };

const FACES = [
  { normal: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { normal: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { normal: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { normal: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { normal: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

function boxes(list) {
  const positions = [], normals = [], indices = [];
  for (const { x: [x0, x1], y: [y0, y1], z: [z0, z1] } of list) {
    for (const { normal, corners } of FACES) {
      const base = positions.length / 3;
      for (const [a, b, c] of corners) {
        positions.push(a ? x1 : x0, b ? z1 : z0, c ? y1 : y0);
        normals.push(...normal);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return { positions, normals, indices };
}

function pavilion(level) {
  const { x: [x0, x1], y: [y0, y1], slab, wall, height, door } = PAVILION, floor = level + slab, top = floor + height;
  const doorFrom = (y0 + wall + y1 - door.width) / 2, doorTo = doorFrom + door.width;
  return {
    floor: [{ x: [x0, x1], y: [y0, y1], z: [level, floor] }],
    walls: [
      { x: [x0, x1], y: [y0, y0 + wall], z: [floor, top] },
      { x: [x0, x0 + wall], y: [y0 + wall, doorFrom], z: [floor, top] },
      { x: [x0, x0 + wall], y: [doorTo, y1], z: [floor, top] },
      { x: [x0, x0 + wall], y: [doorFrom, doorTo], z: [floor + door.height, top] },
    ],
    doorway: { at: [x0 + wall / 2, (doorFrom + doorTo) / 2], width: door.width, height: door.height },
  };
}

export function placeGeometry(node, { path, level }) {
  if (path !== 'yard/court') return null;
  const { floor, walls } = pavilion(level);
  return [
    { name: 'court-floor', layer: 'floor', material: SLAB, ...boxes(floor) },
    { name: 'court-wall', layer: 'walls', material: STONE, ...boxes(walls) },
  ];
}

export function placeData(node, { path, level }) {
  if (path !== 'yard/court') return null;
  return { doorways: [pavilion(level).doorway] };
}
