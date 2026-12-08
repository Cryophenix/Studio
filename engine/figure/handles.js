import { Matrix4, Quaternion, Vector3 } from 'three';
import { derived, framesFrom, localsOf, poseOf } from './pose.js';

const LIMBS = {
  LeftHand: { upper: 'LeftArm', lower: 'LeftForeArm', end: 'LeftHand', pole: 'LeftElbow', bend: [0, 0, -1] },
  RightHand: { upper: 'RightArm', lower: 'RightForeArm', end: 'RightHand', pole: 'RightElbow', bend: [0, 0, -1] },
  LeftFoot: { upper: 'LeftUpLeg', lower: 'LeftLeg', end: 'LeftFoot', pole: 'LeftKnee', bend: [0, 0, 1], foot: ['LeftFoot', 'LeftToeBase', 'LeftToe_End'] },
  RightFoot: { upper: 'RightUpLeg', lower: 'RightLeg', end: 'RightFoot', pole: 'RightKnee', bend: [0, 0, 1], foot: ['RightFoot', 'RightToeBase', 'RightToe_End'] },
};
const POLES = Object.fromEntries(Object.entries(LIMBS).map(([end, limb]) => [limb.pole, end]));
const SPINE = [['Spine', 0.3], ['Spine1', 0.35], ['Spine2', 0.35]];
const NECK = [['Neck', 0.4], ['Head', 0.6]];
const STRAIGHT = Math.sin((0.5 * Math.PI) / 180);
const ON_GROUND = 0.03;
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];
const THUMB_DOWN = 0.7;

export const HAND_SHAPES = {
  open: { thumb: [0, 0, 0], fingers: [0, 0, 0], spread: 0 },
  relaxed: { thumb: [5, 10, 10], fingers: [15, 20, 10], spread: 0 },
  grip: { thumb: [15, 25, 30], fingers: [55, 70, 45], spread: 0 },
  fist: { thumb: [20, 35, 40], fingers: [85, 95, 70], spread: 0 },
};

const v3 = (array) => new Vector3().fromArray(array);
const q4 = (array) => new Quaternion().fromArray(array).normalize();
const copyOf = (handles) => JSON.parse(JSON.stringify(handles));

function frameTurn(a1, b1, a2, b2) {
  const basis = (a, b) => {
    const x = a.clone().normalize();
    const y = b.clone().addScaledVector(x, -b.dot(x)).normalize();
    return new Matrix4().makeBasis(x, y, x.clone().cross(y));
  };
  const from = basis(a1, b1), to = basis(a2, b2);
  return new Quaternion().setFromRotationMatrix(to.multiply(from.transpose()));
}

function perpendicular(d) {
  const other = Math.abs(d.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  return other.cross(d).normalize();
}

const RIGS = new WeakMap();

function rigOf(skeleton) {
  if (RIGS.has(skeleton)) return RIGS.get(skeleton);
  const d = derived(skeleton);
  const at = (name) => {
    if (!d.index.has(name)) throw new Error(`the skeleton has no bone ${name}: it is not on the Studio skeleton`);
    return d.index.get(name);
  };
  const limbs = Object.fromEntries(Object.entries(LIMBS).map(([name, limb]) => {
    const upper = at(limb.upper), lower = at(limb.lower), end = at(limb.end);
    const u = d.restAt[lower].clone().sub(d.restAt[upper]).normalize();
    const natural = v3(limb.bend).cross(u).normalize().applyQuaternion(d.restWorld[upper].clone().invert());
    const foot = limb.foot?.filter((each) => d.index.has(each)).map((each) => d.index.get(each));
    return [name, {
      name, pole: limb.pole, upper, lower, end, parent: d.parent[upper],
      first: d.offset[lower].length(), second: d.offset[end].length(), natural,
      foot, lowest: foot && Math.min(...foot.map((i) => d.restAt[i].y)), ankle: d.restAt[end].y,
    }];
  }));
  const chain = (list) => list.map(([name, weight]) => ({ i: at(name), weight }));
  const fingers = [];
  for (const side of ['Left', 'Right']) {
    const sign = side === 'Left' ? 1 : -1;
    const palm = d.index.get(`${side}HandMiddle1`) ?? d.index.get(`${side}Hand`);
    for (const finger of ['Thumb', ...FINGERS]) for (let k = 1; k <= 3; k++) {
      const i = d.index.get(`${side}Hand${finger}${k}`);
      if (i === undefined) continue;
      const along = d.restAt[d.children[i][0] ?? i].clone().sub(d.restAt[i]);
      if (along.lengthSq() < 1e-12) along.set(sign, 0, 0);
      const curl = finger === 'Thumb' ? d.restAt[palm].clone().sub(d.restAt[i]).normalize().add(new Vector3(0, -THUMB_DOWN, 0)) : new Vector3(0, -1, 0);
      const axis = along.normalize().cross(curl).normalize().applyQuaternion(d.restWorld[i].clone().invert());
      fingers.push({ i, side: `${side}Hand`, thumb: finger === 'Thumb', k: k - 1, axis });
    }
  }
  const made = { d, limbs, spine: chain(SPINE), neck: chain(NECK), hips: d.root, chest: at('Spine2'), head: at('Head'), fingers };
  RIGS.set(skeleton, made);
  return made;
}

function bendNormal(limb, turn, at) {
  const u = at[limb.lower].clone().sub(at[limb.upper]).normalize();
  const v = at[limb.end].clone().sub(at[limb.lower]).normalize();
  const natural = limb.natural.clone().applyQuaternion(turn[limb.upper]);
  const actual = u.clone().cross(v);
  if (actual.length() > STRAIGHT && actual.dot(natural) > 0) return { u, v, n: actual.normalize() };
  return { u, v, n: natural.addScaledVector(u, -natural.dot(u)).normalize() };
}

function bendToward(limb, turn, at) {
  const { n } = bendNormal(limb, turn, at);
  const d = at[limb.end].clone().sub(at[limb.upper]).normalize();
  return d.clone().cross(n).normalize();
}

function spread(locals, chain, target) {
  const before = chain.reduce((turn, { i }) => turn.multiply(locals[i]), new Quaternion());
  const change = target.clone().multiply(before.clone().invert());
  if (change.w < 0) change.set(-change.x, -change.y, -change.z, -change.w);
  const angle = 2 * Math.acos(Math.min(1, change.w));
  const axis = angle > 1e-9 ? new Vector3(change.x, change.y, change.z).normalize() : new Vector3(0, 1, 0);
  let share = 0;
  let above = new Quaternion();
  let rest = new Quaternion();
  for (const { i, weight } of chain) {
    share += weight;
    rest = rest.clone().multiply(locals[i]);
    const turned = new Quaternion().setFromAxisAngle(axis, angle * share).multiply(rest);
    locals[i] = above.clone().invert().multiply(turned);
    above = turned;
  }
}

// The swing-twist split: the twist about y of a turn q is (0, q.y, 0, q.w) normalised.
function flat(rig, turn, i) {
  const rest = rig.d.restWorld[i];
  const change = turn.clone().multiply(rest.clone().invert());
  const twist = new Quaternion(0, change.y, 0, change.w);
  if (twist.lengthSq() < 1e-12) twist.set(0, 0, 0, 1);
  return twist.normalize().multiply(rest);
}

function reachLimb(limb, frames, locals, target, toward, endTurn) {
  const { turn, at } = frames;
  const a = at[limb.upper];
  const { u, v, n: kept } = bendNormal(limb, turn, at);
  const wanted = target.clone().sub(a);
  const far = wanted.length();
  const d = far > 1e-9 ? wanted.clone().divideScalar(far) : at[limb.end].clone().sub(a).normalize();
  const { first, second } = limb;
  const reach = Math.min(Math.max(far, Math.abs(first - second) + 1e-6), first + second - 1e-9);
  let p = toward ? toward.clone().addScaledVector(d, -toward.dot(d)) : null;
  if (!p || p.length() < 1e-6) p = d.clone().cross(kept);
  if (p.length() < 1e-9) p = perpendicular(d);
  p.normalize();
  // Law of cosines: the angle at the upper joint between the line to the target and the upper bone.
  const cos = Math.min(1, Math.max(-1, (first * first + reach * reach - second * second) / (2 * first * reach)));
  const sin = Math.sqrt(1 - cos * cos);
  const mid = a.clone().addScaledVector(d, first * cos).addScaledVector(p, first * sin);
  const end = a.clone().addScaledVector(d, reach);
  const u2 = mid.clone().sub(a).normalize();
  const v2 = end.clone().sub(mid).normalize();
  const n2 = p.clone().cross(d).normalize();
  const upperWorld = frameTurn(u, kept, u2, n2).multiply(turn[limb.upper]);
  const lowerWorld = frameTurn(v, kept, v2, n2).multiply(turn[limb.lower]);
  const parentWorld = limb.parent < 0 ? new Quaternion() : turn[limb.parent];
  locals[limb.upper] = parentWorld.clone().invert().multiply(upperWorld);
  locals[limb.lower] = upperWorld.clone().invert().multiply(lowerWorld);
  if (endTurn) locals[limb.end] = lowerWorld.clone().invert().multiply(endTurn);
  return Math.abs(far - reach) < 1e-6 ? 0 : far - reach;
}

function shapeHand(rig, locals, side, shape) {
  const spec = HAND_SHAPES[shape];
  if (!spec) throw new Error(`no hand shape "${shape}" (${Object.keys(HAND_SHAPES).join(', ')})`);
  for (const finger of rig.fingers) {
    if (finger.side !== side) continue;
    const degrees = (finger.thumb ? spec.thumb : spec.fingers)[finger.k];
    locals[finger.i] = rig.d.rest[finger.i].clone().multiply(new Quaternion().setFromAxisAngle(finger.axis, (degrees * Math.PI) / 180));
  }
}

function handlesFrom(rig, frames, hips, given) {
  const { turn, at } = frames;
  const relative = (from, to) => turn[from].clone().invert().multiply(turn[to]).toArray();
  const handles = {
    hips: { at: [...hips], turn: turn[rig.hips].toArray() },
    chest: { turn: relative(rig.hips, rig.chest), at: at[rig.chest].toArray(), world: turn[rig.chest].toArray() },
    head: { turn: relative(rig.chest, rig.head), at: at[rig.head].toArray(), world: turn[rig.head].toArray() },
  };
  for (const [name, limb] of Object.entries(rig.limbs)) {
    const was = given?.[name];
    const pinned = was ? was.pinned : Boolean(limb.foot);
    const held = was && pinned;
    handles[name] = {
      at: held ? [...was.at] : at[limb.end].toArray(),
      turn: held || was?.turned ? [...was.turn] : turn[limb.end].toArray(),
      pinned,
      turned: Boolean(was?.turned),
      ...(limb.foot ? {} : { shape: was?.shape ?? null }),
    };
    const pole = given?.[limb.pole];
    handles[limb.pole] = {
      toward: pole?.set ? [...pole.toward] : bendToward(limb, turn, at).toArray(),
      set: Boolean(pole?.set),
      at: at[limb.lower].toArray(),
    };
  }
  return handles;
}

export function handlesOf(skeleton, pose) {
  const rig = rigOf(skeleton);
  return handlesFrom(rig, framesFrom(skeleton, pose.hips, localsOf(skeleton, pose)), pose.hips, null);
}

export function solve(skeleton, base, handles, { drag = null, floor = false } = {}) {
  const rig = rigOf(skeleton);
  const locals = localsOf(skeleton, base);
  locals[rig.hips] = q4(handles.hips.turn);
  spread(locals, rig.spine, q4(handles.chest.turn));
  spread(locals, rig.neck, q4(handles.head.turn));
  const baseFrames = framesFrom(skeleton, base.hips, localsOf(skeleton, base));
  let frames = framesFrom(skeleton, handles.hips.at, locals);
  const short = {};
  for (const [name, limb] of Object.entries(rig.limbs)) {
    const handle = handles[name], pole = handles[limb.pole];
    const active = handle.pinned || drag === name || drag === limb.pole;
    if (!active) continue;
    const placed = handle.pinned || drag === name;
    const target = placed ? v3(handle.at) : frames.at[limb.end].clone();
    let endTurn = handle.pinned || handle.turned ? q4(handle.turn) : null;
    if (!endTurn && limb.foot && placed && target.y <= limb.ankle + ON_GROUND) endTurn = flat(rig, baseFrames.turn[limb.end], limb.end);
    const toward = pole.set ? v3(pole.toward) : null;
    short[name] = reachLimb(limb, frames, locals, target, toward, endTurn);
  }
  for (const [name, limb] of Object.entries(rig.limbs)) if (!limb.foot && handles[name].shape) shapeHand(rig, locals, name, handles[name].shape);
  frames = framesFrom(skeleton, handles.hips.at, locals);
  if (floor) {
    for (const [name, limb] of Object.entries(rig.limbs)) {
      if (!limb.foot) continue;
      const lift = limb.lowest - Math.min(...limb.foot.map((i) => frames.at[i].y));
      if (lift <= 1e-6) continue;
      const target = frames.at[limb.end].clone().add(new Vector3(0, lift, 0));
      const pole = handles[limb.pole];
      short[name] = reachLimb(limb, frames, locals, target, pole.set ? v3(pole.toward) : null, frames.turn[limb.end].clone());
      frames = framesFrom(skeleton, handles.hips.at, locals);
    }
  }
  return { pose: poseOf(skeleton, handles.hips.at, locals), handles: handlesFrom(rig, frames, handles.hips.at, handles), short };
}

export function move(skeleton, state, name, change, options = {}) {
  const handles = copyOf(state.handles);
  const handle = handles[name];
  if (!handle) throw new Error(`no handle "${name}"`);
  if (name === 'hips') Object.assign(handle, change.at ? { at: [...change.at] } : {}, change.turn ? { turn: [...change.turn] } : {});
  else if (name === 'chest' || name === 'head') {
    const below = name === 'chest' ? q4(handles.hips.turn) : q4(handles.hips.turn).multiply(q4(handles.chest.turn));
    let world = change.turn ? q4(change.turn) : null;
    if (change.look) {
      const rig = rigOf(skeleton);
      const now = below.clone().multiply(q4(handle.turn));
      const forward = new Vector3(0, 0, 1).applyQuaternion(rig.d.restWorld[rig.head].clone().invert()).applyQuaternion(now);
      const wanted = v3(change.look).sub(v3(handle.at)).normalize();
      world = new Quaternion().setFromUnitVectors(forward, wanted).multiply(now);
    }
    if (world) handle.turn = below.invert().multiply(world).toArray();
  } else if (POLES[name]) {
    if (change.toward) Object.assign(handle, { toward: [...change.toward], set: true });
    if (change.set === false) handle.set = false;
  } else {
    if (change.at) handle.at = [...change.at];
    if (change.turn) Object.assign(handle, { turn: [...change.turn], turned: true });
    for (const key of ['pinned', 'turned', 'shape']) if (key in change) handle[key] = change[key];
  }
  return solve(skeleton, state.pose, handles, { ...options, drag: name });
}
