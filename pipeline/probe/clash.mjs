import { mergedModel, modelReader } from '../bake/nodes.mjs';
import { modelOfMeshes } from '../bake/geometry.mjs';
import { PROJECT } from '../../config.mjs';
import { flag, numberAs } from '../../tools/cli.mjs';
import { segmentCrosses } from './floating.mjs';
import { propsUnder } from './placed.mjs';

export const TOLERANCE = 0.02;
const GRID = 24;

export const takesNodes = true;

export const command = {
  name: 'probe clash',
  usage: `usage: node studio/bin/studio.mjs probe clash <node path>... [--tolerance <m>] [--meshes] [--most <n>] [--json]
  every pair of props of the node and the places under it whose boxes (footprint from the record's size, height from the level up)
  run into each other deeper than the tolerance on every axis, and every prop whose box the solid geometry of a place reaches into that deep;
  with --meshes, only the pairs whose surfaces also cross that deep.
  One line per clash, exit 1 when any`,
  flags: [
    flag('--tolerance <m>', `how deep two props may run into each other and still pass (default ${TOLERANCE} m)`, { as: numberAs('takes metres, 0 or more', (n) => n >= 0) }),
    flag('--meshes', "tests the placed models' surfaces of each pair whose boxes clash: a pair passes when its surfaces do not cross deeper than the tolerance (chairs under tables)"),
    flag('--most <n>', 'clashes printed per node, deepest first', { default: '20', as: numberAs('takes a whole number', (n) => Number.isInteger(n) && n >= 0) }),
    flag('--json', 'prints every finding as JSON'),
  ],
  check: (options) => {
    if (!options.args.length) throw new Error('give at least one node path');
    return options;
  },
};

const boxOfProp = (prop) => ({ min: [prop.plan[0], prop.low, prop.plan[1]], max: [prop.plan[2], prop.high, prop.plan[3]] });
const overlapOf = (a, b) => [0, 1, 2].map((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]));

function boxPairs(props, tolerance) {
  const boxes = props.map(boxOfProp);
  const order = props.map((_, k) => k).sort((a, b) => boxes[a].min[0] - boxes[b].min[0]);
  const pairs = [];
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) {
      const [a, b] = [order[i], order[j]];
      if (boxes[b].min[0] - boxes[a].max[0] > -tolerance) break;
      const depth = overlapOf(boxes[a], boxes[b]);
      if (depth.every((d) => d > tolerance)) pairs.push({ a, b, depth: Math.min(...depth), box: { min: [0, 1, 2].map((k) => Math.max(boxes[a].min[k], boxes[b].min[k])), max: [0, 1, 2].map((k) => Math.min(boxes[a].max[k], boxes[b].max[k])) } });
    }
  }
  return pairs;
}

function trianglesOf(model, region, pad) {
  const list = [];
  for (const part of model.parts) {
    const position = part.attributes.POSITION.values;
    for (let i = 0; i < part.indices.length; i += 3) {
      const corners = [0, 1, 2].map((k) => [0, 1, 2].map((axis) => position[part.indices[i + k] * 3 + axis]));
      const min = [0, 1, 2].map((axis) => Math.min(...corners.map((c) => c[axis])));
      const max = [0, 1, 2].map((axis) => Math.max(...corners.map((c) => c[axis])));
      if ([0, 1, 2].every((axis) => min[axis] <= region.max[axis] + pad && max[axis] >= region.min[axis] - pad)) list.push({ corners, min, max });
    }
  }
  return list;
}

const crosses = (s, t) => [[s, t], [t, s]].some(([p, q]) => [0, 1, 2].some((k) => segmentCrosses(p.corners[k], p.corners[(k + 1) % 3], ...q.corners)));

function meshDepth(modelA, modelB, region, tolerance) {
  const left = trianglesOf(modelA, region, tolerance), right = trianglesOf(modelB, region, tolerance);
  if (!left.length || !right.length) return { depth: 0, crossings: 0 };
  const size = [0, 1, 2].map((axis) => Math.max(1e-6, region.max[axis] - region.min[axis] + 2 * tolerance) / GRID);
  const cellsOf = (t) => [0, 1, 2].map((axis) => [Math.max(0, Math.floor((t.min[axis] - region.min[axis] + tolerance) / size[axis])), Math.min(GRID - 1, Math.floor((t.max[axis] - region.min[axis] + tolerance) / size[axis]))]);
  const grid = new Map();
  right.forEach((t, n) => {
    const [[x0, x1], [y0, y1], [z0, z1]] = cellsOf(t);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const key = (x * GRID + y) * GRID + z;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(n);
    }
  });
  const unionA = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }, unionB = structuredClone(unionA);
  const grow = (union, t) => [0, 1, 2].forEach((axis) => { union.min[axis] = Math.min(union.min[axis], t.min[axis]); union.max[axis] = Math.max(union.max[axis], t.max[axis]); });
  let crossings = 0;
  for (const s of left) {
    const [[x0, x1], [y0, y1], [z0, z1]] = cellsOf(s), seen = new Set();
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      for (const n of grid.get((x * GRID + y) * GRID + z) ?? []) {
        if (seen.has(n)) continue;
        seen.add(n);
        const t = right[n];
        if (![0, 1, 2].every((axis) => s.min[axis] <= t.max[axis] && s.max[axis] >= t.min[axis]) || !crosses(s, t)) continue;
        crossings++;
        grow(unionA, s);
        grow(unionB, t);
      }
    }
  }
  return { depth: crossings ? Math.max(0, Math.min(...overlapOf(unionA, unionB))) : 0, crossings, unionB };
}

function reachInto(hits, box) {
  const union = { min: [0, 1, 2].map((k) => Math.min(...hits.map((t) => t.min[k]))), max: [0, 1, 2].map((k) => Math.max(...hits.map((t) => t.max[k]))) };
  const depth = Math.min(...[0, 1, 2].map((k) => Math.min(union.max[k] - box.min[k], box.max[k] - union.min[k], box.max[k] - box.min[k])));
  return { depth, region: { min: [0, 1, 2].map((k) => Math.max(union.min[k], box.min[k])), max: [0, 1, 2].map((k) => Math.min(union.max[k], box.max[k])) } };
}

function solidPairs(props, solids, tolerance) {
  const pairs = [];
  props.forEach((prop, a) => {
    const box = boxOfProp(prop);
    solids.forEach((solid, s) => {
      const hits = solid.triangles.filter((t) => [0, 1, 2].every((k) => t.min[k] < box.max[k] - tolerance && t.max[k] > box.min[k] + tolerance));
      if (!hits.length) return;
      const { depth, region } = reachInto(hits, box);
      if (depth > tolerance) pairs.push({ a, s, depth, box: region });
    });
  });
  return pairs;
}

export async function clashesIn(path, { tolerance = TOLERANCE, meshes = false } = {}) {
  const { top, props, solids, skipped } = await propsUnder(path);
  const pairs = boxPairs(props, tolerance), withSolids = solidPairs(props, solids, tolerance);
  const modelOf = meshes ? modelReader(PROJECT.content) : null;
  const placed = new Map();
  const modelAt = (k) => {
    if (!placed.has(k)) placed.set(k, mergedModel(props[k].path, [props[k].placed], modelOf).model);
    return placed.get(k);
  };
  const clashes = [], cleared = [];
  for (const pair of pairs) {
    const found = { a: props[pair.a].path, b: props[pair.b].path, boxDepth: pair.depth, at: pair.box.min.map((v, k) => (v + pair.box.max[k]) / 2) };
    if (!meshes) {
      clashes.push(found);
      continue;
    }
    const [modelA, modelB] = [modelAt(pair.a), modelAt(pair.b)];
    if (!modelA.parts.length || !modelB.parts.length) {
      clashes.push({ ...found, note: 'a model is missing: judged by the boxes' });
      continue;
    }
    const mesh = meshDepth(modelA, modelB, pair.box, tolerance);
    if (mesh.depth > tolerance) clashes.push({ ...found, meshDepth: mesh.depth, crossings: mesh.crossings });
    else cleared.push({ ...found, meshDepth: mesh.depth, crossings: mesh.crossings });
  }
  const solidModels = solids.map((solid) => modelOfMeshes(solid.name, [solid.mesh]));
  for (const pair of withSolids) {
    const found = { a: props[pair.a].path, b: solids[pair.s].name, boxDepth: pair.depth, at: pair.box.min.map((v, k) => (v + pair.box.max[k]) / 2) };
    if (!meshes) {
      clashes.push(found);
      continue;
    }
    if (!modelAt(pair.a).parts.length) {
      clashes.push({ ...found, note: 'a model is missing: judged by the box' });
      continue;
    }
    const crossed = meshDepth(modelAt(pair.a), solidModels[pair.s], pair.box, tolerance);
    const mesh = { crossings: crossed.crossings, depth: crossed.crossings ? Math.max(0, reachInto([crossed.unionB], boxOfProp(props[pair.a])).depth) : 0 };
    if (mesh.depth > tolerance) clashes.push({ ...found, meshDepth: mesh.depth, crossings: mesh.crossings });
    else cleared.push({ ...found, meshDepth: mesh.depth, crossings: mesh.crossings });
  }
  clashes.sort((p, q) => (q.meshDepth ?? q.boxDepth) - (p.meshDepth ?? p.boxDepth));
  return { node: top.path, props: props.length, solids: solids.length, pairs: pairs.length + withSolids.length, tolerance, meshes: Boolean(meshes), clashes, cleared, skipped };
}

const metres = (values) => values.map((v) => v.toFixed(2)).join(', ');

export async function run({ args, tolerance = TOLERANCE, meshes, most, json }) {
  const found = await Promise.all(args.map((path) => clashesIn(path, { tolerance, meshes })));
  if (json) console.log(JSON.stringify(found, null, 2));
  else {
    for (const node of found) {
      console.log(`${node.node}  ${node.clashes.length ? `${node.clashes.length} clashes` : 'no clash'} among ${node.props} props${node.solids ? ` and ${node.solids} solid place meshes` : ''}  (tolerance ${node.tolerance} m, ${node.meshes ? `surfaces tested for the ${node.pairs} pairs whose boxes clash, ${node.cleared.length} cleared` : 'boxes from the records'})`);
      for (const clash of node.clashes.slice(0, most)) console.log(`  ${clash.a}  x  ${clash.b}  ${clash.meshDepth !== undefined ? `surfaces cross ${clash.meshDepth.toFixed(3)} m deep (${clash.crossings} crossing triangle pairs)` : `boxes ${clash.boxDepth.toFixed(3)} m deep`}  at (${metres(clash.at)})${clash.note ? `  ${clash.note}` : ''}`);
      if (node.clashes.length > most) console.log(`  and ${node.clashes.length - most} more (--most, --json)`);
      if (node.skipped.length) console.log(`  left out: ${node.skipped.join(', ')}`);
    }
  }
  return found.some((node) => node.clashes.length) ? 1 : 0;
}
