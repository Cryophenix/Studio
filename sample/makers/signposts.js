const REGIONS = { post: 'wood', board: 'paint', cap: 'iron' };
const POST = { width: 0.1, height: 2.1 };
const BOARD = { length: 0.9, height: 0.22, depth: 0.03, below: 0.15, gap: 0.08 };
const CAP = 0.14;
const BOARDS = { one: 1, two: 2 };
const ERRORS = [0.01];
const FACES = [
  [[1, 0, 0], [0, 1, 0], [0, 0, -1]],
  [[-1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[0, 1, 0], [0, 0, -1], [1, 0, 0]],
  [[0, -1, 0], [0, 0, 1], [1, 0, 0]],
  [[0, 0, 1], [0, 1, 0], [1, 0, 0]],
  [[0, 0, -1], [0, 1, 0], [-1, 0, 0]],
];

function addBox(mesh, material, [cx, cy, cz], [sx, sy, sz]) {
  const half = [sx / 2, sy / 2, sz / 2], start = mesh.index.length;
  for (const [normal, up, side] of FACES) {
    const base = mesh.position.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      mesh.position.push(...[0, 1, 2].map((a) => [cx, cy, cz][a] + (normal[a] + side[a] * u + up[a] * v) * half[a]));
      mesh.normal.push(...normal);
    }
    mesh.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  mesh.groups.push({ material, start, count: mesh.index.length - start });
}

function signpost(boards) {
  const mesh = { position: [], normal: [], index: [], groups: [] };
  addBox(mesh, 'post', [0, POST.height / 2, 0], [POST.width, POST.height, POST.width]);
  addBox(mesh, 'cap', [0, POST.height + 0.02, 0], [CAP, 0.04, CAP]);
  for (let n = 0; n < boards; n++) {
    const y = POST.height - BOARD.below - n * (BOARD.height + BOARD.gap), side = n % 2 ? -1 : 1;
    addBox(mesh, 'board', [side * BOARD.length / 2, y, POST.width / 2 + BOARD.depth / 2], [BOARD.length, BOARD.height, BOARD.depth]);
  }
  const groups = mergedGroups(mesh);
  return { position: Float32Array.from(mesh.position), normal: Float32Array.from(mesh.normal), index: Uint32Array.from(mesh.index), groups };
}

function mergedGroups(mesh) {
  const byMaterial = new Map();
  for (const group of mesh.groups) byMaterial.set(group.material, [...(byMaterial.get(group.material) ?? []), group]);
  const order = [], index = [];
  for (const [material, groups] of byMaterial) {
    const start = index.length;
    for (const { start: from, count } of groups) index.push(...mesh.index.slice(from, from + count));
    order.push({ material, start, count: index.length - start });
  }
  mesh.index = index;
  return order;
}

const variantOf = (piece) => piece.split('~')[1];

export const defaultPiece = (asset) => `${asset}~one`;

export function pieceLevels(piece) {
  const boards = BOARDS[variantOf(piece)];
  if (!boards) throw new Error(`a signpost is ${Object.keys(BOARDS).map((name) => `~${name}`).join(' or ')}, not ~${variantOf(piece)}`);
  const whole = signpost(boards), diagonal = Math.hypot(BOARD.length * 2, POST.height, POST.width + BOARD.depth);
  return { levels: [whole, whole], errors: [0, ...ERRORS.map((error) => error / diagonal)], regions: REGIONS };
}
