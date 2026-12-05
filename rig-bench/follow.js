import { AnimationMixer, Vector3 } from 'three';

const NOT_ON_SKELETON = 'has no bone named Hips: it is not on the Studio skeleton (convert it once with studio rig intake)';
const LOW_JOINTS = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftLeg', 'RightLeg'];

const worldPosition = (bone) => bone.getWorldPosition(new Vector3());

export function bonesByName(root) {
  const map = new Map();
  root.traverse((node) => { if (node.isBone && !map.has(node.name)) map.set(node.name, node); });
  return map;
}

function restOf(root, map) {
  root.updateMatrixWorld(true);
  return new Map([...map].map(([name, bone]) => [name, { local: bone.quaternion.clone(), position: bone.position.clone(), at: worldPosition(bone) }]));
}

export function motionSource(scene, clips) {
  const map = bonesByName(scene);
  if (!map.has('Hips')) throw new Error(`the motions' body ${NOT_ON_SKELETON}`);
  const rest = restOf(scene, map);
  const mixer = new AnimationMixer(scene);
  const actions = new Map(clips.map((clip) => [clip.name, mixer.clipAction(clip)]));
  const hips = rest.get('Hips').at.y;
  let posed = null;
  return {
    map, rest, hips, clips,
    posed: () => posed,
    lowestJoint() {
      return Math.min(...LOW_JOINTS.filter((name) => map.has(name)).map((name) => worldPosition(map.get(name)).y - rest.get('LeftFoot').at.y));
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

export function follower(target, source) {
  const map = bonesByName(target);
  if (!map.has('Hips')) throw new Error(`the entry ${NOT_ON_SKELETON}`);
  const rest = restOf(target, map);
  const soles = solesOf(target, map);
  const floor = soles.length ? lowestOf(soles) : 0;
  const hipsBone = map.get('Hips');
  const ratio = hipsBone.position.y / source.map.get('Hips').position.y;
  const shared = [...source.map.keys()].filter((name) => map.has(name));
  const unmapped = [...source.map.keys()].filter((name) => !map.has(name));
  const lifts = new Map();

  function place(lift) {
    for (const name of shared) map.get(name).quaternion.copy(source.map.get(name).quaternion);
    const from = source.map.get('Hips').position, was = source.rest.get('Hips').position;
    hipsBone.position.copy(rest.get('Hips').position);
    hipsBone.position.y += (from.y - was.y) * ratio + lift / Math.max(1e-6, hipsBone.parent.getWorldScale(new Vector3()).y);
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
    if (!posed || !soles.length) return 0;
    const curve = liftsOf(posed.clip);
    const at = (Math.min(Math.max(posed.seconds, 0), posed.clip.duration) / posed.clip.duration) * (curve.length - 1);
    const below = Math.floor(at), above = Math.min(below + 1, curve.length - 1);
    return curve[below] + (curve[above] - curve[below]) * (at - below);
  }

  return {
    map,
    unmapped,
    lowestJoint() {
      return Math.min(...LOW_JOINTS.filter((name) => map.has(name)).map((name) => worldPosition(map.get(name)).y));
    },
    asDelivered() {
      for (const [name, bone] of map) {
        bone.quaternion.copy(rest.get(name).local);
        bone.position.copy(rest.get(name).position);
      }
      target.updateMatrixWorld(true);
    },
    follow() {
      place(liftNow());
    },
  };
}
