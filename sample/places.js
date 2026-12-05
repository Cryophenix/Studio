const STONE = { colour: '#a39a8c', roughness: 0.85, metalness: 0 };
const SLAB = { colour: '#8d8679', roughness: 0.7, metalness: 0 };
const FIGURE = { colour: '#6d5a48', roughness: 0.8, metalness: 0 };
const GRAVEL = { colour: '#6f6a62', roughness: 0.95, metalness: 0 };
const POINTS_A_BOX = 24;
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
  const half = (x0 + x1) / 2, east = [x1 - 0.1, x1];
  return {
    floor: [{ x: [x0, half], y: [y0, y1], z: [level, floor] }, { x: [half, x1], y: [y0, y1], z: [level, floor] }],
    glass: [{ x: east, y: [y0 + wall, y0 + wall + 1], z: [floor, floor + door.height] }],
    rail: [{ x: east, y: [y1 - 0.6, y1], z: [floor, floor + 1] }],
    figure: [{ x: [3, 3.4], y: [6, 6.3], z: [level, level + 1.7] }],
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
  const { floor, walls, glass, rail, figure } = pavilion(level);
  const slabSeed = { values: floor.flatMap((_, k) => Array(POINTS_A_BOX).fill(k + 1)), width: 1 };
  const [x0, y0, x1, y1] = node.box;
  return [
    { name: 'court-ground', layer: 'ground', look: 'ground', material: GRAVEL, positions: [x0, level, y0, x0, level, y1, x1, level, y1, x1, level, y0], normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], indices: [0, 1, 2, 0, 2, 3] },
    { name: 'court-floor', layer: 'floor', look: 'floor', material: SLAB, attributes: { slabSeed }, ...boxes(floor) },
    { name: 'court-wall', layer: 'walls', material: STONE, ...boxes(walls) },
    { name: 'court-glass', layer: 'glass', look: 'clear', ...boxes(glass) },
    { name: 'court-rail', layer: 'standIn', drawn: false, ...boxes(rail) },
    { name: 'court-figure', layer: 'crowd', look: 'crowd', solid: false, feature: 'people', material: FIGURE, ...boxes(figure) },
  ];
}

export function placeData(node, { path, level }) {
  if (path !== 'yard/court') return null;
  return { doorways: [pavilion(level).doorway] };
}
