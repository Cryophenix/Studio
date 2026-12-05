import { Matrix4, Vector3 } from 'three';
import { USHORT, FLOAT, data } from '../gltf.js';
import { frameOf } from '../build.js';
import { studioName } from '../contract.js';
import { localOf, rigid, treeOf, worldsOf } from '../source.js';

const LEGS = ['UpLeg', 'Leg', 'Foot', 'Toe'];
const ARMS = ['Shoulder', 'Arm', 'ForeArm', 'Hand'];
const SPRING_LEAF = 0.25;

const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const quantile = (values, q) => {
  const sorted = Float64Array.from(values).sort();
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
};
const range = (n) => Array.from({ length: n }, (_, k) => k);
const most = (list) => list.reduce((a, b) => (b > a ? b : a), -Infinity);
const least = (list) => list.reduce((a, b) => (b < a ? b : a), Infinity);

class Heap {
  constructor() {
    this.items = [];
  }
  push(item) {
    const items = this.items;
    items.push(item);
    for (let k = items.length - 1; k > 0; ) {
      const up = (k - 1) >> 1;
      if (items[up][0] <= items[k][0]) break;
      [items[up], items[k]] = [items[k], items[up]];
      k = up;
    }
  }
  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length) {
      items[0] = last;
      for (let k = 0; ; ) {
        const [l, r] = [2 * k + 1, 2 * k + 2];
        let least = k;
        if (l < items.length && items[l][0] < items[least][0]) least = l;
        if (r < items.length && items[r][0] < items[least][0]) least = r;
        if (least === k) break;
        [items[least], items[k]] = [items[k], items[least]];
        k = least;
      }
    }
    return top;
  }
  get size() {
    return this.items.length;
  }
}

function body(model) {
  const tree = treeOf({ nodes: model.nodes, scenes: [{ nodes: model.roots }], scene: 0 });
  const world = worldsOf(tree, (index) => localOf(model.nodes[index]));
  const skin = model.skins[0];
  const named = new Map(model.nodes.map((node, index) => [node.name, index]));
  const surface = { co: [], triangles: [], places: [], weights: [] };
  model.nodes.forEach((node, index) => {
    if (node.mesh === undefined || node.skin === undefined) return;
    model.meshes[node.mesh].primitives.forEach((primitive, p) => {
      const base = surface.co.length / 3;
      const positions = primitive.attributes.POSITION.values;
      const joints = primitive.attributes.JOINTS_0.values;
      const weights = primitive.attributes.WEIGHTS_0.values;
      for (let i = 0; i < positions.length / 3; i++) {
        surface.co.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
        const own = new Map();
        for (let c = 0; c < 4; c++) if (weights[i * 4 + c] > 0) own.set(joints[i * 4 + c], (own.get(joints[i * 4 + c]) ?? 0) + weights[i * 4 + c]);
        surface.weights.push(own);
        surface.places.push({ mesh: node.mesh, primitive: p, name: node.name ?? model.meshes[node.mesh].name });
      }
      const indices = primitive.indices ? primitive.indices.values : Uint32Array.from(range(positions.length / 3));
      for (let t = 0; t < indices.length; t += 3) surface.triangles.push([indices[t] + base, indices[t + 1] + base, indices[t + 2] + base, node.mesh, p]);
    });
  });
  surface.co = Float64Array.from(surface.co);
  return { tree, world, skin, named, surface };
}

function linksOf(surface) {
  const links = Array.from({ length: surface.co.length / 3 }, () => []);
  for (const [a, b, c] of surface.triangles) for (const [x, y] of [[a, b], [b, c], [c, a]]) {
    links[x].push(y);
    links[y].push(x);
  }
  const first = new Map();
  for (let i = 0; i < links.length; i++) {
    const key = [0, 1, 2].map((k) => Math.round(surface.co[i * 3 + k] * 1e5)).join(',');
    if (first.has(key)) {
      links[i].push(first.get(key));
      links[first.get(key)].push(i);
    } else first.set(key, i);
  }
  return links;
}

const point = (co, i) => new Vector3(co[i * 3], co[i * 3 + 1], co[i * 3 + 2]);
const meanOf = (co, list) => list.reduce((sum, i) => sum.add(point(co, i)), new Vector3()).divideScalar(Math.max(list.length, 1));
const medianOf = (co, list) => new Vector3(...[0, 1, 2].map((k) => quantile(list.map((i) => co[i * 3 + k]), 0.5)));

function geodesic(links, co, seeds, within) {
  const far = new Map(seeds.map((i) => [i, 0]));
  const heap = new Heap();
  for (const i of seeds) heap.push([0, i]);
  while (heap.size) {
    const [d, i] = heap.pop();
    if (d > (far.get(i) ?? Infinity)) continue;
    for (const n of links[i]) {
      if (!within.has(n)) continue;
      const nd = d + point(co, n).distanceTo(point(co, i));
      if (nd < (far.get(n) ?? Infinity)) {
        far.set(n, nd);
        heap.push([nd, n]);
      }
    }
  }
  return far;
}

function centreLine(co, idx, far, count, band) {
  const reached = idx.filter((i) => far.has(i));
  const top = most(reached.map((i) => far.get(i)));
  return range(count + 1).map((s) => {
    const at = (top * s) / count;
    let near = s === count ? reached.filter((i) => far.get(i) > top - band) : reached.filter((i) => Math.abs(far.get(i) - at) < band);
    if (!near.length) near = [reached.reduce((best, i) => (Math.abs(far.get(i) - at) < Math.abs(far.get(best) - at) ? i : best))];
    return meanOf(co, near);
  });
}

function along(stops, pts) {
  const lengths = range(stops.length - 1).map((k) => stops[k + 1].distanceTo(stops[k]));
  const starts = [0];
  for (const l of lengths) starts.push(starts[starts.length - 1] + l);
  return pts.map((p) => {
    let best = Infinity;
    let at = 0;
    for (let k = 0; k < lengths.length; k++) {
      const d = stops[k + 1].clone().sub(stops[k]);
      const t = Math.min(Math.max(p.clone().sub(stops[k]).dot(d) / d.lengthSq(), 0), 1);
      const dist = p.distanceTo(stops[k].clone().addScaledVector(d, t));
      if (dist < best) [best, at] = [dist, starts[k] + t * lengths[k]];
    }
    return at / starts[starts.length - 1];
  });
}

function shares(count, t) {
  const f = Math.min(Math.max(Math.min(Math.max(t, 0), 1) * count - 0.5, 0), count - 1);
  const i = Math.floor(f);
  const j = Math.min(i + 1, count - 1);
  const u = f - i;
  const out = new Array(count).fill(0);
  out[i] += 1 - u;
  out[j] += u;
  return out;
}

export function addChains(model, spec, labelsOf) {
  const { tree, world, skin, named, surface } = body(model);
  const { co } = surface;
  const links = linksOf(surface);
  const labels = labelsOf(surface);
  const of = (parts) => {
    for (const part of parts) if (!labels.names.includes(part)) throw new Error(`no part named ${part} (${labels.names.join(', ')})`);
    const wanted = new Set(parts.map((part) => labels.names.indexOf(part)));
    return range(co.length / 3).filter((i) => wanted.has(labels.of[i]));
  };
  const jointAt = (given) => {
    const name = studioName(given);
    if (!named.has(name)) throw new Error(`the character has no bone ${given}`);
    return new Vector3().setFromMatrixPosition(world.get(named.get(name)));
  };
  const columnOf = new Map(skin.joints.map((node, k) => [model.nodes[node].name, k]));
  const familyColumns = (kinds) => [...columnOf].filter(([name]) => kinds.some((kind) => name.replace(/^(Left|Right)/, '').startsWith(kind))).map(([, k]) => k);
  const added = [];
  const touched = new Set();
  const report = {};

  const addChain = (names, stops, parent) => {
    const tip = stops[stops.length - 1].clone().addScaledVector(stops[stops.length - 1].clone().sub(stops[stops.length - 2]), SPRING_LEAF);
    const leaf = names[names.length - 1].replace(/_(\d+)$/, (_, n) => `_${Number(n) + 1}`);
    const all = [...names, leaf];
    let above = { node: named.get(parent), frame: rigid(world.get(named.get(parent))).q };
    all.forEach((name, k) => {
      if (named.has(name)) throw new Error(`the character already has a bone ${name}`);
      const head = stops[k];
      const next = k + 1 < stops.length ? stops[k + 1] : tip;
      const y = next.clone().sub(head).normalize();
      const frame = frameOf(y, new Vector3(0, 0, 1).applyQuaternion(above.frame), new Vector3(1, 0, 0).applyQuaternion(above.frame));
      const node = model.nodes.length;
      const parentWorld = world.get(above.node);
      const own = new Matrix4().compose(head, frame, new Vector3(1, 1, 1));
      world.set(node, own);
      const local = rigid(parentWorld.clone().invert().multiply(own));
      model.nodes.push({ name, translation: local.p.toArray(), rotation: local.q.toArray() });
      (model.nodes[above.node].children ??= []).push(node);
      named.set(name, node);
      columnOf.set(name, skin.joints.length);
      skin.joints.push(node);
      added.push(node);
      above = { node, frame };
    });
  };
  const blend = (idx, names, given, strength) => {
    const columns = names.map((name) => columnOf.get(name));
    idx.forEach((i, r) => {
      const c = strength[r];
      if (c <= 0) return;
      const own = surface.weights[i];
      for (const [k, w] of own) own.set(k, w * (1 - c));
      columns.forEach((column, n) => own.set(column, (own.get(column) ?? 0) + given[r][n] * c));
      touched.add(i);
    });
  };
  const move = (idx, sources, target, share) => {
    const to = columnOf.get(target);
    idx.forEach((i, r) => {
      const own = surface.weights[i];
      for (const k of sources) {
        const moved = (own.get(k) ?? 0) * share[r];
        if (!moved) continue;
        own.set(to, (own.get(to) ?? 0) + moved);
        own.set(k, own.get(k) - moved);
      }
      touched.add(i);
    });
  };
  const chainNames = (stem, count) => range(count).map((k) => `${stem}_${k + 1}`);

  if (spec.tail) {
    const idx = of(spec.tail.parts);
    const hips = jointAt('Hips');
    const near = idx.map((i) => point(co, i).distanceTo(hips));
    const closest = least(near);
    const seeds = idx.filter((_, k) => near[k] < closest + 0.03);
    const far = geodesic(links, co, seeds, new Set(idx));
    const count = spec.tail.bones;
    const stops = centreLine(co, idx, far, count, 0.02);
    stops[0] = meanOf(co, seeds);
    const names = chainNames('tail', count);
    addChain(names, stops, 'Hips');
    blend(idx, names, along(stops, idx.map((i) => point(co, i))).map((t) => shares(count, t)), idx.map(() => 1));
    report.tail = { bones: names.length, vertices: idx.length };
  }

  if (spec.hair) {
    const idx = of(spec.hair.parts);
    let centre;
    let radius;
    if (spec.hair.head) {
      const head = of(spec.hair.head);
      const low = [0, 1, 2].map((k) => least(head.map((i) => co[i * 3 + k])));
      const high = [0, 1, 2].map((k) => most(head.map((i) => co[i * 3 + k])));
      centre = new Vector3(...low.map((v, k) => (v + high[k]) / 2));
      radius = quantile(head.map((i) => point(co, i).distanceTo(centre)), 0.5);
    } else {
      const ears = of(spec.hair.skull.parts);
      const low = [0, 1, 2].map((k) => least(ears.map((i) => co[i * 3 + k])));
      const high = [0, 1, 2].map((k) => most(ears.map((i) => co[i * 3 + k])));
      centre = new Vector3(...low.map((v, k) => (v + high[k]) / 2));
      radius = centre.distanceTo(jointAt(spec.hair.skull.bone));
    }
    const loose = idx.map((i) => smooth(radius, 1.5 * radius, point(co, i).distanceTo(centre)) * smooth(-centre.z, -centre.z + 0.5 * radius, -co[i * 3 + 2]));
    const highest = most(idx.map((i) => co[i * 3 + 1]));
    const top = idx.filter((i) => co[i * 3 + 1] > highest - 0.01);
    const far = geodesic(links, co, top, new Set(idx));
    const count = spec.hair.bones;
    const fall = idx.filter((_, k) => loose[k] > 0.5);
    const stops = centreLine(co, fall, far, count, 0.02);
    stops[0] = meanOf(co, top);
    const names = chainNames('hair', count);
    addChain(names, stops, 'Head');
    const t = along(stops, idx.map((i) => point(co, i)));
    const strength = loose.map((l, k) => l * smooth(0, 1 / count, t[k]));
    blend(idx, names, t.map((x) => shares(count, x)), strength);
    report.hair = { bones: names.length, vertices: strength.filter((s) => s > 0.5).length, radius: +radius.toFixed(3) };
  }

  const free = new Set();
  const skirtSet = new Set();
  if (spec.coat) {
    const info = spec.coat;
    const hips = jointAt('Hips');
    const top = hips.y;
    const below = of(info.parts).filter((i) => co[i * 3 + 1] < top);
    const legColumns = familyColumns(LEGS);
    const armColumns = familyColumns(ARMS);
    const weightSum = (i, columns) => columns.reduce((s, k) => s + (surface.weights[i].get(k) ?? 0), 0);
    const sleeve = below.map((i) => ['Left', 'Right'].some((side) => {
      const p = jointAt(`${side}ForeArm`);
      const d = jointAt(`${side}Hand`).sub(p);
      const q = point(co, i);
      const t = q.clone().sub(p).dot(d) / d.lengthSq();
      const r = q.distanceTo(p.clone().addScaledVector(d, Math.min(Math.max(t, 0), 1.4)));
      return r < info.sleeve && t < 1.4;
    }) && weightSum(i, armColumns) > weightSum(i, legColumns));
    const skirt = below.filter((_, k) => !sleeve[k]);
    for (const i of skirt) skirtSet.add(i);
    const angle = skirt.map((i) => (Math.atan2(co[i * 3] - hips.x, co[i * 3 + 2] - hips.z) * 180) / Math.PI);
    const perSide = Math.floor(info.chains / 2);
    const count = info.bones;
    move(skirt, legColumns, 'Hips', skirt.map((i) => smooth(top, top - info.blend, co[i * 3 + 1])));
    let chainNo = 0;
    const around = angle.map((a) => (a > 0 ? a : 360 + a));
    const sides = [];
    for (const sign of [1, -1]) {
      const mine = range(skirt.length).filter((k) => angle[k] * sign > 0);
      const a = mine.map((k) => Math.abs(angle[k]));
      const centres = range(perSide).map((j) => quantile(a, (j + 0.5) / perSide));
      const chains = centres.map((ac) => {
        const reach = Math.max(10, perSide > 1 ? (centres[1] - centres[0]) / 2 : 30);
        const window = mine.filter((_, n) => Math.abs(a[n] - ac) < reach);
        const low = quantile(window.map((k) => co[skirt[k] * 3 + 1]), 0.02);
        const stops = range(count + 1).map((s) => {
          const y = top + ((low - top) * s) / count;
          const band = window.filter((k) => Math.abs(co[skirt[k] * 3 + 1] - y) < 0.02);
          return medianOf(co, (band.length ? band : window).map((k) => skirt[k]));
        });
        stops[0].y = top;
        chainNo++;
        const names = chainNames(`coat_${chainNo}`, count);
        addChain(names, stops, 'Hips');
        return { key: sign > 0 ? ac : 360 - ac, names, top, low };
      });
      sides.push({ mine, chains });
    }
    const groups = info.closed ? [{ mine: [...sides[0].mine, ...sides[1].mine], chains: [...sides[0].chains, ...sides[1].chains] }] : sides;
    for (const { mine, chains } of groups) {
      chains.sort((x, y) => x.key - y.key);
      const keys = chains.map((chain) => chain.key);
      const givenNames = chains.flatMap((chain) => chain.names);
      const given = mine.map((k) => {
        const value = around[k];
        let u;
        if (value <= keys[0]) u = 0;
        else if (value >= keys[keys.length - 1]) u = keys.length - 1;
        else {
          const j = keys.findIndex((key) => key > value) - 1;
          u = j + (value - keys[j]) / (keys[j + 1] - keys[j]);
        }
        const lo = Math.floor(u);
        const hi = Math.min(lo + 1, keys.length - 1);
        const f = u - lo;
        const row = new Array(givenNames.length).fill(0);
        chains.forEach((chain, j) => {
          const share = (lo === j ? 1 - f : 0) + (hi === j && hi !== lo ? f : 0);
          if (!share) return;
          const t = (chain.top - co[skirt[k] * 3 + 1]) / (chain.top - chain.low);
          shares(count, t).forEach((s, b) => (row[j * count + b] += s * share));
        });
        return row;
      });
      const strength = mine.map((k) => smooth(top, top - info.blend, co[skirt[k] * 3 + 1]));
      blend(mine.map((k) => skirt[k]), givenNames, given, strength);
      mine.forEach((k, n) => {
        if (strength[n] > 0.5) free.add(skirt[k]);
      });
    }
    report.coat = { chains: chainNo, vertices: skirt.length, sleeve: sleeve.filter(Boolean).length };
  }

  if (spec.sleeves) {
    const info = spec.sleeves;
    report.sleeves = info.parts.map((part) => {
      const idx = of([part]);
      const middle = meanOf(co, idx);
      const side = ['Left', 'Right'].reduce((best, s) => (middle.distanceTo(jointAt(`${s}ForeArm`)) < middle.distanceTo(jointAt(`${best}ForeArm`)) ? s : best));
      const p = jointAt(`${side}ForeArm`);
      const d = jointAt(`${side}Hand`).sub(p);
      const t = idx.map((i) => point(co, i).sub(p).dot(d) / d.lengthSq());
      const start = info.from;
      const end = quantile(t, 0.98);
      const count = info.bones;
      const stops = range(count + 1).map((s) => {
        const at = start + ((end - start) * s) / count;
        const band = idx.filter((_, k) => Math.abs(t[k] - at) < 0.1);
        return band.length ? medianOf(co, band) : p.clone().addScaledVector(d, at);
      });
      stops[0] = p.clone().addScaledVector(d, start);
      const forearm = `${side}ForeArm`;
      move(idx, familyColumns(LEGS), forearm, idx.map(() => 1));
      const names = chainNames(`sleeve_${side[0]}`, count);
      addChain(names, stops, forearm);
      const strength = t.map((x) => smooth(start, start + info.blend, x));
      blend(idx, names, along(stops, idx.map((i) => point(co, i))).map((x) => shares(count, x)), strength);
      return { part, side, bones: names.length, vertices: strength.filter((s) => s > 0.5).length };
    });
  }

  const pairs = [];
  for (const [given, parts] of Object.entries(spec.rigid ?? {})) {
    const bone = studioName(given);
    if (!columnOf.has(bone)) throw new Error(`the character has no bone ${given}`);
    const idx = of(parts);
    blend(idx, [bone], idx.map(() => [1]), idx.map(() => 1));
    const held = new Set(idx);
    pairs.push([(i) => held.has(i), (i) => !held.has(i)]);
  }
  if (spec.coat) pairs.push([(i) => free.has(i), (i) => !skirtSet.has(i)]);
  const cut = new Set();
  for (const [triangle, [a, b, c]] of surface.triangles.entries()) {
    for (const [one, other] of pairs) if ([a, b, c].some(one) && [a, b, c].some(other)) cut.add(triangle);
  }
  report.facesCut = cut.size;
  report.bones = added.map((node) => model.nodes[node].name);
  write(model, surface, cut, added, world);
  return report;
}

function write(model, surface, cut, added, world) {
  const skin = model.skins[0];
  const ibm = new Float32Array(skin.joints.length * 16);
  ibm.set(skin.inverseBindMatrices.values.subarray(0, (skin.joints.length - added.length) * 16));
  added.forEach((node, k) => world.get(node).clone().invert().toArray(ibm, (skin.joints.length - added.length + k) * 16));
  skin.inverseBindMatrices = data(ibm, 'MAT4');
  let base = 0;
  const kept = new Map();
  surface.triangles.forEach(([a, b, c, mesh, p], t) => {
    if (cut.has(t)) return;
    const key = `${mesh}/${p}`;
    if (!kept.has(key)) kept.set(key, []);
    kept.get(key).push(a, b, c);
  });
  model.nodes.forEach((node) => {
    if (node.mesh === undefined || node.skin === undefined) return;
    model.meshes[node.mesh].primitives.forEach((primitive, p) => {
      const count = primitive.attributes.POSITION.values.length / 3;
      const joints = new Uint16Array(count * 4);
      const weights = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        const list = [...surface.weights[base + i]].filter(([, w]) => w > 1e-4).sort((x, y) => y[1] - x[1]).slice(0, 4);
        const sum = list.reduce((s, [, w]) => s + w, 0) || 1;
        list.forEach(([k, w], c) => {
          joints[i * 4 + c] = k;
          weights[i * 4 + c] = w / sum;
        });
      }
      primitive.attributes.JOINTS_0 = data(joints, 'VEC4', USHORT);
      primitive.attributes.WEIGHTS_0 = data(weights, 'VEC4', FLOAT);
      primitive.indices = data(Uint32Array.from((kept.get(`${node.mesh}/${p}`) ?? []).map((v) => v - base)), 'SCALAR', primitive.indices?.component ?? 5125);
      base += count;
    });
  });
  for (const animation of model.animations) {
    const times = animation.channels[0]?.times ?? Float32Array.of(0);
    for (const node of added) {
      const q = model.nodes[node].rotation;
      const values = new Float32Array(times.length * 4);
      for (let k = 0; k < times.length; k++) values.set(q, k * 4);
      animation.channels.push({ node, path: 'rotation', times, values });
    }
  }
}

export function labelsFromMeshes(surface) {
  const names = [...new Set(surface.places.map((place) => place.name))].sort();
  return { names, of: surface.places.map((place) => names.indexOf(place.name)) };
}

export function labelsFromSegments(segments) {
  return (surface) => {
    const { co, triangles } = surface;
    const parts = segments.parts;
    const box = (points) => {
      const low = [Infinity, Infinity, Infinity];
      const high = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < points.length; i += 3) for (let k = 0; k < 3; k++) {
        low[k] = Math.min(low[k], points[i + k]);
        high[k] = Math.max(high[k], points[i + k]);
      }
      return { low, high, size: high.map((h, k) => h - low[k]) };
    };
    const own = box(co);
    const every = Float64Array.from(parts.flatMap((part) => [...part.points]));
    let theirs = box(every);
    const ratio = own.size[0] / own.size[2];
    const turned = Math.abs(theirs.size[2] / theirs.size[0] - ratio) < Math.abs(theirs.size[0] / theirs.size[2] - ratio);
    const turn = (p) => (turned ? [p[2], p[1], -p[0]] : p);
    const turnedPoints = parts.map((part) => {
      const out = new Float64Array(part.points.length);
      for (let i = 0; i < part.points.length; i += 3) out.set(turn([part.points[i], part.points[i + 1], part.points[i + 2]]), i);
      return out;
    });
    theirs = box(Float64Array.from(turnedPoints.flatMap((points) => [...points])));
    const scale = own.size[1] / theirs.size[1];
    const centre = (b) => b.low.map((v, k) => (v + b.high[k]) / 2);
    const [oc, tc] = [centre(own), centre(theirs)];
    const cell = own.size[1] / 64;
    const grid = new Map();
    const keyOf = (p) => p.map((v) => Math.floor(v / cell)).join(',');
    turnedPoints.forEach((points, label) => {
      for (const [a, b, c] of segments.parts[label].triangles) {
        const middle = [0, 1, 2].map((k) => ((points[a * 3 + k] + points[b * 3 + k] + points[c * 3 + k]) / 3 - tc[k]) * scale + oc[k]);
        const key = keyOf(middle);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push([middle, label]);
      }
    });
    const nearest = (p) => {
      const [x, y, z] = p.map((v) => Math.floor(v / cell));
      for (let r = 0; r < 64; r++) {
        let best = null;
        let bestD = Infinity;
        for (let i = x - r; i <= x + r; i++) for (let j = y - r; j <= y + r; j++) for (let k = z - r; k <= z + r; k++) {
          if (Math.max(Math.abs(i - x), Math.abs(j - y), Math.abs(k - z)) !== r) continue;
          for (const [m, label] of grid.get(`${i},${j},${k}`) ?? []) {
            const d = Math.hypot(m[0] - p[0], m[1] - p[1], m[2] - p[2]);
            if (d < bestD) [best, bestD] = [label, d];
          }
        }
        if (best !== null && bestD <= r * cell) return best;
      }
      return 0;
    };
    const votes = Array.from({ length: co.length / 3 }, () => new Array(parts.length).fill(0));
    for (const [a, b, c] of triangles) {
      const label = nearest([0, 1, 2].map((k) => (co[a * 3 + k] + co[b * 3 + k] + co[c * 3 + k]) / 3));
      for (const v of [a, b, c]) votes[v][label]++;
    }
    return { names: parts.map((part) => part.name), of: votes.map((row) => row.indexOf(most(row))) };
  };
}

export function segmentsOf(source) {
  const { json, read } = source;
  const tree = treeOf(json);
  const world = worldsOf(tree, (index) => localOf(json.nodes[index]));
  const parts = [];
  for (const index of tree.order) {
    const node = json.nodes[index];
    if (node.mesh === undefined) continue;
    const points = [];
    const triangles = [];
    for (const primitive of json.meshes[node.mesh].primitives) {
      const base = points.length / 3;
      const { values } = read(primitive.attributes.POSITION);
      const v = new Vector3();
      for (let i = 0; i < values.length; i += 3) {
        v.set(values[i], values[i + 1], values[i + 2]).applyMatrix4(world.get(index));
        points.push(v.x, v.y, v.z);
      }
      const indices = primitive.indices !== undefined ? read(primitive.indices).values : Uint32Array.from(range(values.length / 3));
      for (let t = 0; t < indices.length; t += 3) triangles.push([indices[t] + base, indices[t + 1] + base, indices[t + 2] + base]);
    }
    parts.push({ name: node.name ?? json.meshes[node.mesh].name, points: Float64Array.from(points), triangles });
  }
  return { parts };
}

