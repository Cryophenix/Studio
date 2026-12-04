import { AnimationMixer, Quaternion, Vector3 } from 'three';

const SIDES = { Left: ['left', 'l'], Right: ['right', 'r'] };
const SIDED = {
  Shoulder: ['shoulder', 'clavicle', 'collar'],
  Arm: ['arm', 'upperarm', 'uparm'],
  ForeArm: ['forearm', 'lowerarm', 'elbow'],
  Hand: ['hand', 'wrist'],
  UpLeg: ['upleg', 'thigh', 'upperleg', 'hip'],
  Leg: ['leg', 'calf', 'shin', 'knee', 'lowerleg'],
  Foot: ['foot', 'ankle'],
  ToeBase: ['toebase', 'toe', 'toe0', 'ball'],
};
const MIDDLE = {
  Hips: ['hips', 'pelvis'],
  Spine: ['spine', 'spine01', 'spine1', 'spine001'],
  Spine1: ['spine1', 'spine02', 'spine2', 'spine002'],
  Spine2: ['spine2', 'spine03', 'spine3', 'chest', 'spine003'],
  Neck: ['neck', 'neck01', 'spine004'],
  Head: ['head', 'spine006'],
};
const RIGIFY_MIDDLE = { spine: 'Hips', spine001: 'Spine', spine002: 'Spine1', spine003: 'Spine2', spine004: 'Neck', spine006: 'Head' };
const MIXAMO_MIDDLE = { hips: 'Hips', spine: 'Spine', spine1: 'Spine1', spine2: 'Spine2', neck: 'Neck', head: 'Head' };
const CHAINS = [['Hips', 'Spine'], ['Spine', 'Spine1'], ['Spine1', 'Spine2'], ['Spine2', 'Neck'], ['Neck', 'Head']];
for (const side of Object.keys(SIDES)) {
  const limbs = [['Shoulder', 'Arm'], ['Arm', 'ForeArm'], ['ForeArm', 'Hand'], ['UpLeg', 'Leg'], ['Leg', 'Foot']];
  for (const [a, b] of limbs) CHAINS.push([side + a, side + b]);
}
export const CANONICAL = [...Object.keys(MIDDLE), ...Object.keys(SIDES).flatMap((side) => Object.keys(SIDED).map((part) => side + part))];

const plain = (name) => name.replace(/^mixamorig\d*:?/i, '').replace(/^(def|org|bip0*1|bip)[-_ .:]?/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function sideOf(name) {
  const words = name.replace(/^mixamorig\d*:?/i, '').replace(/^(def|org|bip0*1|bip)[-_ .:]?/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (const [side, marks] of Object.entries(SIDES)) {
    if (words.some((word) => marks.includes(word))) return { side, rest: words.filter((word) => !marks.includes(word)).join('') };
    const word = words.join('');
    for (const mark of marks) if (word.startsWith(mark) && mark.length > 1) return { side, rest: word.slice(mark.length) };
  }
  return null;
}

export function canonicalName(name) {
  const sided = sideOf(name);
  if (sided) {
    const part = Object.entries(SIDED).find(([, words]) => words.includes(sided.rest) || words.includes(sided.rest.replace(/\d+$/, '')));
    return part ? sided.side + part[0] : null;
  }
  const word = plain(name);
  if (/^(def|org)[-_ .]/i.test(name)) return RIGIFY_MIDDLE[word] ?? null;
  return MIXAMO_MIDDLE[word] ?? Object.entries(MIDDLE).find(([, words]) => words.includes(word))?.[0] ?? null;
}

export function mapBones(bones, given = {}) {
  const map = new Map();
  for (const [canonical, name] of Object.entries(given)) {
    const bone = bones.find((each) => each.name === name);
    if (bone) map.set(canonical, bone);
  }
  for (const bone of bones) {
    const canonical = canonicalName(bone.name);
    if (canonical && !map.has(canonical)) map.set(canonical, bone);
  }
  return map;
}

const worldQuaternion = (bone) => bone.getWorldQuaternion(new Quaternion());
const worldPosition = (bone) => bone.getWorldPosition(new Vector3());

function restOf(root, map) {
  root.updateMatrixWorld(true);
  const rest = new Map();
  for (const [name, bone] of map) rest.set(name, { local: bone.quaternion.clone(), position: bone.position.clone(), world: worldQuaternion(bone), at: worldPosition(bone) });
  return rest;
}

function setWorld(bone, world) {
  const parent = bone.parent.getWorldQuaternion(new Quaternion()).invert();
  bone.quaternion.copy(parent.multiply(world));
  bone.updateMatrixWorld(true);
}

function alignTo(target, map, source) {
  for (const [from, to] of CHAINS) {
    const bone = map.get(from), child = map.get(to), a = source.rest.get(from), b = source.rest.get(to);
    if (!bone || !child || !a || !b) continue;
    const want = b.at.clone().sub(a.at).normalize();
    const have = worldPosition(child).sub(worldPosition(bone)).normalize();
    if (want.lengthSq() < 0.5 || have.lengthSq() < 0.5) continue;
    setWorld(bone, new Quaternion().setFromUnitVectors(have, want).multiply(worldQuaternion(bone)));
  }
  target.updateMatrixWorld(true);
}

export function motionSource(scene, clips) {
  const bones = [];
  scene.traverse((node) => { if (node.isBone) bones.push(node); });
  const map = mapBones(bones);
  const rest = restOf(scene, map);
  const mixer = new AnimationMixer(scene);
  const actions = new Map(clips.map((clip) => [clip.name, mixer.clipAction(clip)]));
  const hips = rest.get('Hips').at.y;
  let posed = null;
  return {
    map, rest, hips, clips,
    posed: () => posed,
    lowestJoint() {
      return Math.min(...['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftLeg', 'RightLeg'].filter((name) => map.has(name)).map((name) => worldPosition(map.get(name)).y - rest.get('LeftFoot').at.y));
    },
    pose(clipName, seconds) {
      for (const action of actions.values()) action.stop();
      const action = actions.get(clipName);
      if (!action) throw new Error(`no clip "${clipName}" in the bench's motions`);
      action.play();
      mixer.setTime(Math.min(seconds, action.getClip().duration - 1e-3));
      scene.updateMatrixWorld(true);
      posed = { clip: action.getClip(), seconds };
    },
    rested() {
      posed = null;
      for (const action of actions.values()) action.stop();
      for (const [name, bone] of map) {
        bone.quaternion.copy(rest.get(name).local);
        bone.position.copy(rest.get(name).position);
      }
      scene.updateMatrixWorld(true);
    },
  };
}

const FEET = ['LeftFoot', 'LeftToeBase', 'RightFoot', 'RightToeBase'];
const SOLE_SHARE = 0.5;
const SOLE_POINTS = 400;
const LIFT_RATE = 60;
const LIFT_SETTLE = 0.08;

function heaviestBone(mesh, vertex) {
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  let heaviest = 0;
  for (let k = 1; k < 4; k++) if (skinWeight.getComponent(vertex, k) > skinWeight.getComponent(vertex, heaviest)) heaviest = k;
  return mesh.skeleton.bones[skinIndex.getComponent(vertex, heaviest)];
}

function footOf(bone, feet) {
  for (let node = bone; node; node = node.parent) if (feet.has(node)) return node;
  return null;
}

function solesOf(target, map) {
  const feet = new Set(FEET.filter((name) => map.has(name)).map((name) => map.get(name)));
  const found = new Map([...feet].map((foot) => [foot, []]));
  target.updateMatrixWorld(true);
  target.traverse((mesh) => {
    if (!mesh.isSkinnedMesh || !mesh.visible || !mesh.geometry.attributes.skinIndex) return;
    const position = mesh.geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const foot = footOf(heaviestBone(mesh, i), feet);
      if (!foot) continue;
      const v = new Vector3().fromBufferAttribute(position, i);
      mesh.applyBoneTransform(i, v);
      found.get(foot).push(v.applyMatrix4(mesh.matrixWorld));
    }
  });
  const soles = [];
  for (const [foot, points] of found) {
    if (!points.length) continue;
    const low = points.reduce((least, p) => Math.min(least, p.y), Infinity), high = points.reduce((most, p) => Math.max(most, p.y), -Infinity);
    const kept = points.filter((p) => p.y <= low + (high - low) * SOLE_SHARE);
    const stride = Math.max(1, Math.ceil(kept.length / SOLE_POINTS));
    const into = foot.matrixWorld.clone().invert();
    soles.push({ foot, points: kept.filter((_, i) => i % stride === 0).map((p) => p.clone().applyMatrix4(into)) });
  }
  return soles;
}

function lowestOf(soles) {
  let lowest = Infinity;
  const v = new Vector3();
  for (const { foot, points } of soles) for (const p of points) lowest = Math.min(lowest, v.copy(p).applyMatrix4(foot.matrixWorld).y);
  return lowest;
}

function settled(raw, reach) {
  const widest = raw.map((_, i) => Math.max(...raw.slice(Math.max(0, i - reach), i + reach + 1)));
  return widest.map((_, i) => {
    const near = widest.slice(Math.max(0, i - reach), i + reach + 1);
    return near.reduce((sum, each) => sum + each, 0) / near.length;
  });
}

export function retargeter(target, bones, source, given = {}) {
  const map = mapBones(bones, given);
  const delivered = restOf(target, map);
  const soles = solesOf(target, map);
  const floor = soles.length ? lowestOf(soles) : 0;
  alignTo(target, map, source);
  const rest = restOf(target, map);
  const hips = rest.get('Hips')?.at.y ?? 1;
  const order = CANONICAL.filter((name) => map.has(name) && source.map.has(name));
  const unmapped = CANONICAL.filter((name) => !map.has(name));
  const lifts = new Map();

  function place(lift) {
    for (const name of order) {
      const from = source.map.get(name), was = source.rest.get(name);
      const turn = worldQuaternion(from).multiply(was.world.clone().invert());
      setWorld(map.get(name), turn.multiply(rest.get(name).world));
    }
    const hipsBone = map.get('Hips');
    if (hipsBone) {
      const rise = (worldPosition(source.map.get('Hips')).y - source.hips) * (hips / source.hips);
      const parent = hipsBone.parent;
      const at = rest.get('Hips').at.clone();
      at.y += rise + lift;
      hipsBone.position.copy(parent.worldToLocal(at));
      hipsBone.updateMatrixWorld(true);
    }
    target.updateMatrixWorld(true);
  }

  function liftsOf(clip) {
    if (!lifts.has(clip)) {
      const was = source.posed();
      const count = Math.max(2, Math.ceil(clip.duration * LIFT_RATE) + 1);
      const raw = Array.from({ length: count }, (_, i) => {
        source.pose(clip.name, (clip.duration * i) / (count - 1));
        place(0);
        return Math.max(0, floor - lowestOf(soles));
      });
      source.pose(was.clip.name, was.seconds);
      lifts.set(clip, settled(raw, Math.round(LIFT_SETTLE * LIFT_RATE)));
    }
    return lifts.get(clip);
  }

  function liftNow() {
    const posed = source.posed?.();
    if (!posed || !soles.length || !map.has('Hips')) return 0;
    const curve = liftsOf(posed.clip);
    const at = (Math.min(Math.max(posed.seconds, 0), posed.clip.duration) / posed.clip.duration) * (curve.length - 1);
    const below = Math.floor(at), above = Math.min(below + 1, curve.length - 1);
    return curve[below] + (curve[above] - curve[below]) * (at - below);
  }

  return {
    map,
    unmapped,
    lowestJoint() {
      return Math.min(...['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftLeg', 'RightLeg'].filter((name) => map.has(name)).map((name) => worldPosition(map.get(name)).y));
    },
    asDelivered() {
      for (const [name, bone] of map) {
        bone.quaternion.copy(delivered.get(name).local);
        bone.position.copy(delivered.get(name).position);
      }
      target.updateMatrixWorld(true);
    },
    follow() {
      place(liftNow());
    },
  };
}
