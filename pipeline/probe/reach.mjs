import { BODY } from '../../pages/scene/body.js';
import { flag, numberAs } from '../../tools/cli.mjs';
import { viewsOnDisk } from '../../engine/scene/disk.mjs';
import { cleanPath } from '../../engine/scene/nodes.js';
import { planBoxText, propsUnder } from './placed.mjs';

const CELL = 0.1;
const MARGIN = 1;
const MOST_CELLS = 4e6;
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export const takesNodes = true;

export const command = {
  name: 'probe reach',
  usage: `usage: node studio/bin/studio.mjs probe reach <node path>... [--cell <m>] [--most <n>] [--json]
  can a person (radius ${BODY.radius} m, stepping over ${BODY.step} m) walk, at the node's level, from where its cameras stand
  (from the edge of its box when no camera stands at eye height) to every place under it and up to every prop taller than a step?
  Props block by their footprints, solid place geometry by its triangles between knee and chest height; one line per camera standing inside a prop, per place and per prop out of reach; exit 1 when any`,
  flags: [
    flag('--cell <m>', `the size of one square of the walking grid (default ${CELL} m)`, { as: numberAs('takes metres', (n) => n > 0) }),
    flag('--most <n>', 'findings printed per kind and node', { default: '20', as: numberAs('takes a whole number', (n) => Number.isInteger(n) && n >= 0) }),
    flag('--json', 'prints every finding as JSON'),
  ],
  check: (options) => {
    if (!options.args.length) throw new Error('give at least one node path');
    return options;
  },
};

function standingCameras(path, level) {
  return Object.values(viewsOnDisk()).flat().filter((camera) => {
    const under = cleanPath(camera.under ?? '');
    return (under === path || under.startsWith(`${path}/`)) && Math.abs(camera.z - level - BODY.eye) <= BODY.step && Array.isArray(camera.at);
  });
}

function planGap([x, y], corners) {
  const [a, b, c] = corners.map((p) => [p[0], p[2]]);
  const side = (p, q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const turns = [side(a, b), side(b, c), side(c, a)];
  if (turns.every((t) => t >= 0) || turns.every((t) => t <= 0)) return 0;
  const toSegment = (p, q) => {
    const d = [q[0] - p[0], q[1] - p[1]], length = d[0] * d[0] + d[1] * d[1];
    const s = length ? Math.max(0, Math.min(1, ((x - p[0]) * d[0] + (y - p[1]) * d[1]) / length)) : 0;
    return Math.hypot(x - p[0] - d[0] * s, y - p[1] - d[1] * s);
  };
  return Math.min(toSegment(a, b), toSegment(b, c), toSegment(c, a));
}

async function reachIn(path, cell) {
  const { top, level, box, props, places, solids, skipped } = await propsUnder(path);
  if (!box) throw new Error(`${path} has no box and no props to make one from`);
  const [x0, y0] = [box[0] - MARGIN, box[1] - MARGIN];
  const width = Math.ceil((box[2] - box[0] + 2 * MARGIN) / cell), height = Math.ceil((box[3] - box[1] + 2 * MARGIN) / cell);
  if (width * height > MOST_CELLS) throw new Error(`${path} needs ${width * height} grid squares at ${cell} m: give a larger --cell`);
  const at = (i, j) => j * width + i;
  const cellOf = ([x, y]) => [Math.floor((x - x0) / cell), Math.floor((y - y0) / cell)];
  const centre = (i, j) => [x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell];
  const blocking = props.filter((prop) => prop.high - level > BODY.step && Math.abs(prop.low - level) <= BODY.step);
  const owner = new Int32Array(width * height).fill(-1);
  const padded = (plan, pad) => [plan[0] - pad, plan[1] - pad, plan[2] + pad, plan[3] + pad];
  const inside = ([x, y], plan) => x >= plan[0] && x <= plan[2] && y >= plan[1] && y <= plan[3];
  blocking.forEach((prop, n) => {
    const area = padded(prop.plan, BODY.radius);
    const [i0, j0] = cellOf([area[0], area[1]]), [i1, j1] = cellOf([area[2], area[3]]);
    for (let j = Math.max(0, j0); j <= Math.min(height - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(width - 1, i1); i++) if (inside(centre(i, j), area)) owner[at(i, j)] = n;
  });
  const walls = solids.map((solid) => ({ ...solid, triangles: solid.triangles.filter((t) => t.min[1] < level + BODY.chest && t.max[1] > level + BODY.knee) })).filter((solid) => solid.triangles.length);
  walls.forEach((solid, s) => {
    for (const t of solid.triangles) {
      const [i0, j0] = cellOf([t.min[0] - BODY.radius, t.min[2] - BODY.radius]), [i1, j1] = cellOf([t.max[0] + BODY.radius, t.max[2] + BODY.radius]);
      for (let j = Math.max(0, j0); j <= Math.min(height - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(width - 1, i1); i++) if (planGap(centre(i, j), t.corners) <= BODY.radius) owner[at(i, j)] = blocking.length + s;
    }
  });
  const holderName = (n) => (n < blocking.length ? blocking[n].path : walls[n - blocking.length].name);
  const reached = new Uint8Array(width * height), queue = [];
  const visit = (i, j) => {
    if (i < 0 || j < 0 || i >= width || j >= height || reached[at(i, j)] || owner[at(i, j)] >= 0) return;
    reached[at(i, j)] = 1;
    queue.push(i, j);
  };
  const cameras = standingCameras(top.path, level);
  const inProps = [];
  for (const camera of cameras) {
    const [i, j] = cellOf(camera.at);
    const holder = i >= 0 && j >= 0 && i < width && j < height ? owner[at(i, j)] : -1;
    if (holder >= 0) inProps.push({ camera: `${cleanPath(camera.under)}/${camera.name}`, at: camera.at, prop: holderName(holder) });
    else visit(i, j);
  }
  const from = cameras.length - inProps.length ? `${cameras.length - inProps.length} standing cameras` : 'the edge of its box';
  if (!(cameras.length - inProps.length)) for (let i = 0; i < width; i++) for (let j = 0; j < height; j++) if (i === 0 || j === 0 || i === width - 1 || j === height - 1) visit(i, j);
  for (let k = 0; k < queue.length; k += 2) {
    const [i, j] = [queue[k], queue[k + 1]];
    for (const [di, dj] of STEPS) {
      const blocked = (bi, bj) => bi >= 0 && bj >= 0 && bi < width && bj < height && owner[at(bi, bj)] >= 0;
      if (di && dj && (blocked(i + di, j) || blocked(i, j + dj))) continue;
      visit(i + di, j + dj);
    }
  }
  const touched = new Set();
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    if (!reached[at(i, j)]) continue;
    for (const [di, dj] of STEPS) {
      const [ni, nj] = [i + di, j + dj];
      if (ni >= 0 && nj >= 0 && ni < width && nj < height && owner[at(ni, nj)] >= 0) touched.add(owner[at(ni, nj)]);
    }
  }
  const placeReached = (place) => {
    const [i0, j0] = cellOf([place.written.box[0], place.written.box[1]]), [i1, j1] = cellOf([place.written.box[2], place.written.box[3]]);
    for (let j = Math.max(0, j0); j <= Math.min(height - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(width - 1, i1); i++) if (reached[at(i, j)]) return true;
    return false;
  };
  const placesOut = places.filter((place) => !placeReached(place)).map((place) => ({ place: place.path, box: place.written.box }));
  const propsOut = blocking.map((prop, n) => ({ prop, n })).filter(({ n }) => !touched.has(n)).map(({ prop }) => ({ prop: prop.path, plan: prop.plan }));
  return { node: top.path, level, cell, from, cameras: cameras.length, blocking: blocking.length, walls: walls.length, places: places.length, inProps, placesOut, propsOut, skipped };
}

export async function run({ args, cell = CELL, most, json }) {
  const found = await Promise.all(args.map((path) => reachIn(path, cell)));
  if (json) console.log(JSON.stringify(found, null, 2));
  else {
    for (const node of found) {
      const faults = node.inProps.length + node.placesOut.length + node.propsOut.length;
      console.log(`${node.node}  ${faults ? `${faults} out of reach` : 'everything in reach'}  (from ${node.from}, level ${node.level}, ${node.places} places, ${node.blocking} props taller than a step, ${node.walls} solid place meshes between knee and chest, ${node.cell} m squares)`);
      for (const one of node.inProps.slice(0, most)) console.log(`  camera ${one.camera} stands inside ${one.prop} at (${one.at.join(', ')})`);
      for (const one of node.placesOut.slice(0, most)) console.log(`  place ${one.place} (${planBoxText(one.box)}) cannot be walked to`);
      for (const one of node.propsOut.slice(0, most)) console.log(`  prop ${one.prop} (${planBoxText(one.plan)}) cannot be walked up to`);
      if (node.skipped.length) console.log(`  left out: ${node.skipped.join(', ')}`);
    }
  }
  return found.some((node) => node.inProps.length || node.placesOut.length || node.propsOut.length) ? 1 : 0;
}
