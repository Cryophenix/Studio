import { Quaternion, Vector3 } from 'three';

const DIGITS = 5;
const SAME = 1e-5;
const DEGREES = 180 / Math.PI;

const listOf = (bones) => (bones instanceof Map ? [...bones.values()] : [...bones]);
const mapOf = (bones) => (bones instanceof Map ? bones : new Map(listOf(bones).map((bone) => [bone.name, bone])));
const round = (value, digits = DIGITS) => Number(value.toFixed(digits)) + 0;

export function skeletonOf(bones) {
  const list = listOf(bones);
  const named = new Map(list.map((bone) => [bone.name, bone]));
  const order = [];
  const walk = (bone) => {
    order.push(bone);
    for (const child of bone.children) if (named.get(child.name) === child) walk(child);
  };
  for (const bone of list) if (!bone.parent || named.get(bone.parent.name) !== bone.parent) walk(bone);
  return {
    names: order.map((bone) => bone.name),
    parents: order.map((bone) => (bone.parent && named.get(bone.parent.name) === bone.parent ? bone.parent.name : null)),
    offsets: order.map((bone) => bone.position.toArray()),
    rest: order.map((bone) => bone.quaternion.toArray()),
  };
}

const DERIVED = new WeakMap();

export function derived(skeleton) {
  if (DERIVED.has(skeleton)) return DERIVED.get(skeleton);
  const index = new Map(skeleton.names.map((name, i) => [name, i]));
  const parent = skeleton.parents.map((name) => (name === null ? -1 : index.get(name)));
  const offset = skeleton.offsets.map((each) => new Vector3().fromArray(each));
  const rest = skeleton.rest.map((each) => new Quaternion().fromArray(each));
  const restWorld = [], restAt = [];
  skeleton.names.forEach((_, i) => {
    const up = parent[i];
    restWorld[i] = up < 0 ? rest[i].clone() : restWorld[up].clone().multiply(rest[i]);
    restAt[i] = up < 0 ? offset[i].clone() : offset[i].clone().applyQuaternion(restWorld[up]).add(restAt[up]);
  });
  const twin = skeleton.names.map((name) => {
    const other = name.startsWith('Left') ? `Right${name.slice(4)}` : name.startsWith('Right') ? `Left${name.slice(5)}` : name;
    return index.has(other) ? index.get(other) : index.get(name);
  });
  const children = skeleton.names.map(() => []);
  parent.forEach((up, i) => { if (up >= 0) children[up].push(i); });
  const made = { index, parent, offset, rest, restWorld, restAt, twin, children, root: parent.indexOf(-1) };
  DERIVED.set(skeleton, made);
  return made;
}

export function restPose(skeleton) {
  const { offset, root } = derived(skeleton);
  return { hips: offset[root].toArray(), turns: {} };
}

export function localsOf(skeleton, pose) {
  const { rest } = derived(skeleton);
  return skeleton.names.map((name, i) => (pose.turns[name] ? new Quaternion().fromArray(pose.turns[name]).normalize() : rest[i].clone()));
}

export function poseOf(skeleton, hips, locals) {
  const turns = {};
  skeleton.names.forEach((name, i) => { turns[name] = locals[i].toArray(); });
  return { hips: hips.toArray ? hips.toArray() : [...hips], turns };
}

export function compact(skeleton, pose, digits = DIGITS) {
  const { rest } = derived(skeleton);
  const turns = {};
  skeleton.names.forEach((name, i) => {
    const turn = pose.turns[name];
    if (!turn) return;
    const q = new Quaternion().fromArray(turn).normalize();
    if (q.dot(rest[i]) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    if (1 - Math.abs(q.dot(rest[i])) < SAME * SAME) return;
    turns[name] = q.toArray().map((value) => round(value, digits));
  });
  return { hips: pose.hips.map((value) => round(value, digits)), turns };
}

export function readPose(skeleton, bones) {
  const map = mapOf(bones);
  const { root } = derived(skeleton);
  const turns = {};
  for (const name of skeleton.names) if (map.has(name)) turns[name] = map.get(name).quaternion.toArray();
  return { hips: map.get(skeleton.names[root]).position.toArray(), turns };
}

export function writePose(skeleton, pose, bones) {
  const map = mapOf(bones);
  const { root } = derived(skeleton);
  const locals = localsOf(skeleton, pose);
  skeleton.names.forEach((name, i) => {
    const bone = map.get(name);
    if (!bone) return;
    bone.quaternion.copy(locals[i]);
    if (i === root) bone.position.fromArray(pose.hips);
  });
}

export function framesFrom(skeleton, hips, locals) {
  const { parent, offset, root } = derived(skeleton);
  const turn = [], at = [];
  skeleton.names.forEach((_, i) => {
    const up = parent[i];
    turn[i] = up < 0 ? locals[i].clone() : turn[up].clone().multiply(locals[i]);
    at[i] = i === root ? new Vector3().fromArray(hips) : up < 0 ? offset[i].clone() : offset[i].clone().applyQuaternion(turn[up]).add(at[up]);
  });
  return { turn, at };
}

export function frames(skeleton, pose) {
  return framesFrom(skeleton, pose.hips, localsOf(skeleton, pose));
}

export function joints(skeleton, pose) {
  const { at } = frames(skeleton, pose);
  return Object.fromEntries(skeleton.names.map((name, i) => [name, at[i].toArray()]));
}

// A reflection through the plane x = 0 sends a turn (x, y, z, w) to (x, -y, -z, w).
const reflected = (q) => new Quaternion(q.x, -q.y, -q.z, q.w);

export function mirror(skeleton, pose) {
  const { restWorld, twin, parent } = derived(skeleton);
  const { turn } = frames(skeleton, pose);
  const world = skeleton.names.map((_, i) => {
    const from = twin[i];
    const change = turn[from].clone().multiply(restWorld[from].clone().invert());
    return reflected(change).multiply(restWorld[i]);
  });
  const locals = world.map((q, i) => (parent[i] < 0 ? q.clone() : world[parent[i]].clone().invert().multiply(q)));
  const [x, y, z] = pose.hips;
  return poseOf(skeleton, [-x, y, z], locals);
}

export function blend(skeleton, a, b, t) {
  const from = localsOf(skeleton, a), to = localsOf(skeleton, b);
  const locals = from.map((q, i) => q.clone().slerp(to[i], t));
  return poseOf(skeleton, a.hips.map((value, k) => value + (b.hips[k] - value) * t), locals);
}

export function difference(skeleton, a, b, names = skeleton.names) {
  const { index } = derived(skeleton);
  const from = localsOf(skeleton, a), to = localsOf(skeleton, b);
  const bones = {};
  let worst = { bone: null, degrees: 0 };
  for (const name of names) {
    if (!index.has(name)) continue;
    const i = index.get(name);
    const degrees = from[i].angleTo(to[i]) * DEGREES;
    bones[name] = degrees;
    if (degrees > worst.degrees) worst = { bone: name, degrees };
  }
  return { bones, worst, hips: Math.hypot(...a.hips.map((value, k) => value - b.hips[k])) };
}
