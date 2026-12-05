import { Matrix4, Quaternion, Vector3 } from 'three';
import { decide, detect, mapOf, normal, problems } from './contract.js';

const SNAP_DEG = 10;
const CENTIMETRES_ABOVE_M = 20;

export function localOf(node) {
  if (node.matrix) return new Matrix4().fromArray(node.matrix);
  return new Matrix4().compose(
    new Vector3(...(node.translation ?? [0, 0, 0])),
    new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
    new Vector3(...(node.scale ?? [1, 1, 1])),
  );
}

export function rigid(matrix) {
  const p = new Vector3();
  const q = new Quaternion();
  const s = new Vector3();
  matrix.decompose(p, q, s);
  return { p, q: q.normalize() };
}

export function treeOf(json) {
  const nodes = json.nodes ?? [];
  const parent = new Map();
  nodes.forEach((node, index) => (node.children ?? []).forEach((child) => parent.set(child, index)));
  const roots = json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, index) => index).filter((index) => !parent.has(index));
  const order = [];
  const walk = (index) => {
    order.push(index);
    for (const child of nodes[index].children ?? []) walk(child);
  };
  roots.forEach(walk);
  const depth = new Map();
  for (const index of order) depth.set(index, parent.has(index) ? depth.get(parent.get(index)) + 1 : 0);
  return { nodes, parent, order, depth, reached: new Set(order) };
}

export function worldsOf(tree, locals) {
  const world = new Map();
  for (const index of tree.order) {
    const local = locals(index);
    world.set(index, tree.parent.has(index) ? world.get(tree.parent.get(index)).clone().multiply(local) : local);
  }
  return world;
}

const AXIS_TURNS = (() => {
  const axes = [new Vector3(1, 0, 0), new Vector3(-1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(0, 0, -1)];
  const turns = [];
  for (const x of axes) for (const y of axes) {
    if (Math.abs(x.dot(y)) > 0.5) continue;
    const z = x.clone().cross(y);
    turns.push(new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)));
  }
  return turns;
})();

const degrees = (radians) => (radians * 180) / Math.PI;

function facingTurn(at) {
  const left = at('LeftUpLeg').clone().sub(at('RightUpLeg'));
  const feet = at('LeftFoot').clone().add(at('RightFoot')).multiplyScalar(0.5);
  const up = at('Head').clone().sub(feet);
  left.normalize();
  up.addScaledVector(left, -up.dot(left)).normalize();
  const front = left.clone().cross(up);
  const measured = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(left, up, front)).invert();
  let best = null;
  let bestAngle = Infinity;
  for (const turn of AXIS_TURNS) {
    const angle = degrees(turn.angleTo(measured));
    if (angle < bestAngle) [best, bestAngle] = [turn, angle];
  }
  return bestAngle <= SNAP_DEG ? { turn: best.clone(), snapped: true, off: bestAngle } : { turn: measured, snapped: false, off: bestAngle };
}

export function bonesOf(json, tree = treeOf(json)) {
  const { nodes, parent } = tree;
  const usedSkins = [...new Set(tree.order.filter((index) => nodes[index].mesh !== undefined && nodes[index].skin !== undefined).map((index) => nodes[index].skin))];
  const joints = new Set(usedSkins.flatMap((skin) => json.skins[skin].joints));
  const skinned = joints.size > 0;
  const underJoint = (index) => {
    for (let at = parent.get(index); at !== undefined; at = parent.get(at)) if (joints.has(at)) return true;
    return false;
  };
  const boneIndices = tree.order.filter((index) => nodes[index].mesh === undefined && nodes[index].camera === undefined && (skinned ? joints.has(index) || underJoint(index) : true));
  const bones = boneIndices.map((index) => ({ index, name: nodes[index].name ?? `node${index}`, joint: skinned ? joints.has(index) : true, parent: parent.get(index) }));
  return { bones, usedSkins, skinned };
}

export function withParents(map, bones) {
  const byNormal = new Map(bones.map((bone) => [normal(bone.name), bone]));
  for (const [child, to] of Object.entries(map.parents ?? {})) {
    if (byNormal.has(child) && byNormal.has(to)) byNormal.get(child).parent = byNormal.get(to).index;
  }
  return bones;
}

export function sourceRig(src, { family } = {}) {
  const { json } = src;
  const tree = treeOf(json);
  const { nodes, parent } = tree;
  const rest = worldsOf(tree, (index) => localOf(nodes[index]));
  const { bones, usedSkins, skinned } = bonesOf(json, tree);
  const map = family ? mapOf(family) : detect(bones.map((bone) => bone.name), json.asset?.generator);
  if (!map) throw new Error('no family matches this rig: give --family, or add a map in pipeline/rig/maps/');
  withParents(map, bones);
  const kinds = decide(map, bones);
  const { out: faults, sourceOf } = problems(map, bones, kinds);

  const scene = new Map();
  const skinSpace = new Map();
  if (skinned) {
    const ibm = (skin, joint) => {
      const entry = json.skins[skin];
      const k = entry.joints.indexOf(joint);
      if (entry.inverseBindMatrices === undefined) return new Matrix4();
      return new Matrix4().fromArray(src.read(entry.inverseBindMatrices).values, k * 16);
    };
    const hips = sourceOf.get('Hips')?.index;
    const shallowest = (list) => list.reduce((best, joint) => (tree.depth.get(joint) < tree.depth.get(best) ? joint : best));
    const ranked = [...usedSkins].sort((a, b) => {
      const hasHips = (skin) => (json.skins[skin].joints.includes(hips) ? 1 : 0);
      return hasHips(b) - hasHips(a) || json.skins[b].joints.length - json.skins[a].joints.length;
    });
    const reference = ranked[0];
    const top = shallowest(json.skins[reference].joints);
    const sceneOfBind = rest.get(top).clone().multiply(ibm(reference, top));
    for (const skin of ranked) {
      const own = json.skins[skin].joints;
      const shared = own.filter((joint) => json.skins[reference].joints.includes(joint));
      let toReference;
      if (skin === reference) toReference = new Matrix4();
      else if (shared.length) {
        const joint = shallowest(shared);
        toReference = ibm(reference, joint).invert().multiply(ibm(skin, joint));
      } else {
        const joint = shallowest(own);
        toReference = sceneOfBind.clone().invert().multiply(rest.get(joint)).multiply(ibm(skin, joint));
      }
      skinSpace.set(skin, sceneOfBind.clone().multiply(toReference));
      for (const joint of own) if (!scene.has(joint)) scene.set(joint, skinSpace.get(skin).clone().multiply(ibm(skin, joint).invert()));
    }
    for (const bone of bones) {
      if (scene.has(bone.index)) continue;
      const nodeParent = parent.get(bone.index);
      scene.set(bone.index, scene.get(nodeParent).clone().multiply(rest.get(nodeParent).clone().invert().multiply(rest.get(bone.index))));
    }
  } else for (const bone of bones) scene.set(bone.index, rest.get(bone.index).clone());

  const at = (name) => {
    const bone = sourceOf.get(name);
    if (!bone) throw new Error(`the rig has no ${name}: it cannot be measured`);
    return new Vector3().setFromMatrixPosition(scene.get(bone.index));
  };
  const facing = faults.length ? { turn: new Quaternion(), snapped: true, off: 0 } : facingTurn(at);
  const turned = (name) => at(name).applyQuaternion(facing.turn);
  let unit = 1;
  if (!faults.length) {
    const top = turned(sourceOf.has('HeadTop_End') ? 'HeadTop_End' : 'Head').y;
    const low = Math.min(turned('LeftFoot').y, turned('RightFoot').y);
    if (top - low > CENTIMETRES_ABOVE_M) unit = 0.01;
    const toe = sourceOf.has('LeftToeBase') ? turned('LeftToeBase').sub(turned('LeftFoot')) : null;
    if (toe && toe.z < 0 && Math.abs(toe.z) > Math.abs(toe.x)) faults.push('the toes point backwards once the left side is on +X: left and right names look swapped');
  }
  const normalise = new Matrix4().makeRotationFromQuaternion(facing.turn).premultiply(new Matrix4().makeScale(unit, unit, unit));
  const restOf = new Map([...scene].map(([index, matrix]) => [index, rigid(normalise.clone().multiply(matrix))]));
  return { src, json, tree, map, family: map.family, bones, boneAt: new Map(bones.map((bone) => [bone.index, bone])), kinds, faults, sourceOf, skinned, usedSkins, skinSpace, scene, normalise, facing, unit, rest: restOf, nodeRest: rest };
}

export function sampler(src, animation, samplerIndex) {
  const entry = animation.samplers[samplerIndex];
  const times = src.read(entry.input).values;
  const output = src.read(entry.output);
  return { times, values: output.values, size: output.size, interpolation: entry.interpolation ?? 'LINEAR' };
}

function find(times, t) {
  let low = 0;
  let high = times.length - 1;
  if (t <= times[0]) return [0, 0, 0];
  if (t >= times[high]) return [high, high, 0];
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (times[mid] <= t) low = mid;
    else high = mid;
  }
  return [low, high, (t - times[low]) / (times[high] - times[low])];
}

export function sampleAt(track, t, path) {
  const { times, values, interpolation } = track;
  const width = path === 'rotation' ? 4 : 3;
  const [a, b, u] = find(times, t);
  if (interpolation === 'CUBICSPLINE') {
    const value = (k, part) => Array.from({ length: width }, (_, c) => values[(k * 3 + part) * width + c]);
    if (a === b) return value(a, 1);
    const span = times[b] - times[a];
    const u2 = u * u;
    const u3 = u2 * u;
    const p0 = value(a, 1);
    const m0 = value(a, 2);
    const p1 = value(b, 1);
    const m1 = value(b, 0);
    const out = p0.map((_, c) => (2 * u3 - 3 * u2 + 1) * p0[c] + (u3 - 2 * u2 + u) * span * m0[c] + (-2 * u3 + 3 * u2) * p1[c] + (u3 - u2) * span * m1[c]);
    if (path === 'rotation') {
      const length = Math.hypot(...out);
      return out.map((v) => v / length);
    }
    return out;
  }
  const value = (k) => Array.from({ length: width }, (_, c) => values[k * width + c]);
  if (interpolation === 'STEP' || a === b) return value(a);
  if (path === 'rotation') {
    const q = new Quaternion(...value(a)).normalize().slerp(new Quaternion(...value(b)).normalize(), u);
    return [q.x, q.y, q.z, q.w];
  }
  const va = value(a);
  const vb = value(b);
  return va.map((v, c) => v + (vb[c] - v) * u);
}

export function clipsOf(rig) {
  const { src, json, tree } = rig;
  return (json.animations ?? []).map((animation) => {
    const tracks = new Map();
    let duration = 0;
    for (const channel of animation.channels) {
      const node = channel.target.node;
      if (node === undefined || !tree.reached.has(node) || !['translation', 'rotation', 'scale'].includes(channel.target.path)) continue;
      const track = sampler(src, animation, channel.sampler);
      duration = Math.max(duration, track.times[track.times.length - 1]);
      if (!tracks.has(node)) tracks.set(node, {});
      tracks.get(node)[channel.target.path] = track;
    }
    return { name: animation.name ?? 'clip', tracks, duration };
  });
}

export function poseAt(rig, clip, t) {
  const { tree } = rig;
  const worlds = worldsOf(tree, (index) => {
    const node = tree.nodes[index];
    const track = clip.tracks.get(index);
    if (!track) return localOf(node);
    const base = node.matrix ? rigidTrs(node.matrix) : { t: node.translation ?? [0, 0, 0], r: node.rotation ?? [0, 0, 0, 1], s: node.scale ?? [1, 1, 1] };
    const tr = track.translation ? sampleAt(track.translation, t, 'translation') : base.t;
    const ro = track.rotation ? sampleAt(track.rotation, t, 'rotation') : base.r;
    const sc = track.scale ? sampleAt(track.scale, t, 'scale') : base.s;
    return new Matrix4().compose(new Vector3(...tr), new Quaternion(...ro).normalize(), new Vector3(...sc));
  });
  const out = new Map();
  for (const bone of rig.bones) out.set(bone.index, rigid(rig.normalise.clone().multiply(worlds.get(bone.index))));
  return out;
}

function rigidTrs(matrix) {
  const p = new Vector3();
  const q = new Quaternion();
  const s = new Vector3();
  new Matrix4().fromArray(matrix).decompose(p, q, s);
  return { t: p.toArray(), r: [q.x, q.y, q.z, q.w], s: s.toArray() };
}
